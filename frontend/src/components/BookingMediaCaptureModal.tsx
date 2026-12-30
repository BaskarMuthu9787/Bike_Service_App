import { useCallback, useEffect, useRef, useState } from "react";
import { BOOKING_MEDIA_MAX_VIDEO_BYTES } from "../lib/bookingMediaLimits";
import MediaPreviewOverlay from "./MediaPreviewOverlay";
import { Button } from "./ui";

type CaptureMode = "photo" | "video";

type Props = {
  mode: CaptureMode;
  onClose: () => void;
  onCaptured: (file: File) => void;
};

function pickVideoMime(): string {
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
    "video/mp4",
  ];
  for (const m of candidates) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(m)) return m;
  }
  return "video/webm";
}

export default function BookingMediaCaptureModal({ mode, onClose, onCaptured }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const previewUrlRef = useRef<string | null>(null);
  const startIdRef = useRef(0);

  const [error, setError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [previewBlob, setPreviewBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");

  const revokePreview = useCallback(() => {
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewUrl(null);
    setPreviewBlob(null);
  }, []);

  const stopStream = useCallback(() => {
    startIdRef.current += 1; // a camera that is still opening is no longer wanted
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCamera = useCallback(async () => {
    setError(null);
    stopStream();
    revokePreview();
    const startId = startIdRef.current;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera is not supported in this browser. Use Choose files instead.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode },
        audio: mode === "video",
      });
      if (startId !== startIdRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const el = videoRef.current;
      if (el) {
        el.srcObject = stream;
        await el.play();
      }
    } catch {
      if (startId !== startIdRef.current) return;
      setError("Could not access camera or microphone. Allow permission or use Choose files.");
    }
  }, [facingMode, mode, revokePreview, stopStream]);

  useEffect(() => {
    void startCamera();
    return () => {
      if (recorderRef.current?.state === "recording") {
        recorderRef.current.stop();
      }
      stopStream();
      revokePreview();
    };
  }, [startCamera, stopStream, revokePreview]);

  useEffect(() => {
    if (!recording) return;
    const id = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  const setPreviewFromBlob = (blob: Blob) => {
    revokePreview();
    const url = URL.createObjectURL(blob);
    previewUrlRef.current = url;
    setPreviewBlob(blob);
    setPreviewUrl(url);
    stopStream();
  };

  const takePhoto = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) setPreviewFromBlob(blob);
      },
      "image/jpeg",
      0.9,
    );
  };

  const startRecording = () => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === "undefined") {
      setError("Video recording is not supported here. Use Choose files instead.");
      return;
    }
    chunksRef.current = [];
    const mime = pickVideoMime();
    try {
      const rec = new MediaRecorder(stream, { mimeType: mime });
      recorderRef.current = rec;
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mime.split(";")[0] || "video/webm" });
        setRecording(false);
        setRecordSeconds(0);
        if (blob.size > BOOKING_MEDIA_MAX_VIDEO_BYTES) {
          setError(
            `Recording is too large (${(blob.size / (1024 * 1024)).toFixed(1)} MB). Max video is 25 MB — record a shorter clip.`,
          );
          void startCamera();
          return;
        }
        if (blob.size > 0) setPreviewFromBlob(blob);
      };
      rec.start(250);
      setRecording(true);
      setRecordSeconds(0);
    } catch {
      setError("Could not start recording.");
    }
  };

  const stopRecording = () => {
    if (recorderRef.current?.state === "recording") {
      recorderRef.current.stop();
    }
  };

  const retake = () => {
    revokePreview();
    void startCamera();
  };

  const confirm = () => {
    if (!previewBlob) return;
    if (mode === "photo") {
      onCaptured(new File([previewBlob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
    } else {
      const type = previewBlob.type || "video/webm";
      const ext = type.includes("mp4") ? "mp4" : "webm";
      onCaptured(new File([previewBlob], `video-${Date.now()}.${ext}`, { type }));
    }
    onClose();
  };

  const title = mode === "photo" ? "Take photo" : "Record video";

  return (
    <MediaPreviewOverlay
      title={title}
      onClose={() => {
        if (recording) stopRecording();
        onClose();
      }}
      footer={
        previewBlob ? (
          <>
            <Button type="button" variant="secondary" onClick={retake}>
              Retake
            </Button>
            <Button type="button" onClick={confirm}>
              Add to booking
            </Button>
          </>
        ) : (
          <>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setFacingMode((f) => (f === "environment" ? "user" : "environment"))}
              disabled={recording}
            >
              Flip camera
            </Button>
            {mode === "photo" ? (
              <Button type="button" onClick={takePhoto} disabled={Boolean(error) || recording}>
                Capture
              </Button>
            ) : recording ? (
              <Button type="button" variant="danger" onClick={stopRecording}>
                Stop ({recordSeconds}s)
              </Button>
            ) : (
              <Button type="button" onClick={startRecording} disabled={Boolean(error)}>
                Start recording
              </Button>
            )}
          </>
        )
      }
    >
      <div className="flex flex-col items-center gap-3 p-2 w-full">
        {error && (
          <p className="text-sm text-red-600 dark:text-red-400 m-0 text-center max-w-md">{error}</p>
        )}
        {previewUrl ? (
          mode === "photo" ? (
            <img
              src={previewUrl}
              alt="Captured preview"
              className="max-h-[min(60dvh,520px)] w-auto max-w-full rounded-lg object-contain"
            />
          ) : (
            <video
              src={previewUrl}
              className="max-h-[min(60dvh,520px)] max-w-full rounded-lg"
              controls
              playsInline
            />
          )
        ) : (
          <video
            ref={videoRef}
            className="max-h-[min(60dvh,520px)] w-full max-w-full rounded-lg bg-black object-contain mirror-preview"
            autoPlay
            playsInline
            muted
          />
        )}
        {!previewUrl && mode === "video" && !error && (
          <p className="text-xs text-muted m-0 text-center">
            Live capture uses your camera and mic. Max 25 MB per video (same as uploaded files).
          </p>
        )}
      </div>
    </MediaPreviewOverlay>
  );
}