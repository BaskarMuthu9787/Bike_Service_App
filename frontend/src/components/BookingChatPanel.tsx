import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import CameraAltOutlined from "@mui/icons-material/CameraAltOutlined";
import DescriptionOutlined from "@mui/icons-material/DescriptionOutlined";
import MicNoneOutlined from "@mui/icons-material/MicNoneOutlined";
import SendRounded from "@mui/icons-material/SendRounded";
import StopRounded from "@mui/icons-material/StopRounded";
import { useSnackbar } from "notistack";
import { useGetChatQuery, useLazyGetOlderChatQuery, useSendChatMutation } from "../app/api";
import { useAuthMediaUrl } from "../hooks/useAuthMediaUrl";
import { useAppSelector } from "../hooks/redux";
import { CHAT_PAGE_SIZE, mergeMessages } from "../lib/chatHistory";
import {
  CHAT_MAX_VOICE_SECONDS,
  CHAT_MAX_VIDEO_BYTES,
  classifyChatFile,
  validateChatFileClient,
  type ChatMessageType,
} from "../lib/chatMediaLimits";
import { openLiveSocket } from "../lib/liveSocket";
import { chatAttachmentDownloadPath, downloadAuthenticatedFile } from "../lib/mediaUrl";
import { Button } from "./ui";
import type { ChatMessage } from "../types";

type Props = {
  bookingId: number;
};

function ChatAttachmentBubble({
  msg,
  bookingId,
  mine,
}: {
  msg: ChatMessage;
  bookingId: number;
  mine: boolean;
}) {
  const token = useAppSelector((s) => s.auth.access);
  const path =
    msg.attachment_url || chatAttachmentDownloadPath(bookingId, msg.id);
  const needsMedia = ["image", "video", "audio", "document"].includes(msg.message_type);
  const { url: mediaUrl, loading, failed } = useAuthMediaUrl(needsMedia ? path : null);
  const { enqueueSnackbar } = useSnackbar();
  const name = msg.original_filename || "attachment";
  const isPdf = name.toLowerCase().endsWith(".pdf") || msg.mime_type === "application/pdf";

  const mediaShell = mine
    ? "rounded-lg bg-white text-gray-900 p-2 shadow-sm"
    : "rounded-lg bg-[var(--color-surface)] border border-[var(--color-border)] p-2";

  const onDownload = async () => {
    try {
      const dl = chatAttachmentDownloadPath(bookingId, msg.id, true);
      await downloadAuthenticatedFile(dl, token, name);
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : "Download failed", { variant: "error" });
    }
  };

  const onOpenPreview = async () => {
    if (!token) return;
    try {
      const res = await fetch(path, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error("Preview failed");
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      window.open(objectUrl, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch {
      enqueueSnackbar("Could not open preview", { variant: "error" });
    }
  };

  return (
    <div className="space-y-1.5 min-w-[200px] max-w-full">
      {msg.body && (
        <p
          className={`chat-bubble-text m-0 whitespace-pre-wrap text-sm ${mine ? "text-white" : ""}`}
        >
          {msg.body}
        </p>
      )}

      {loading && <p className={`text-xs ${mine ? "text-white/80" : "text-muted"}`}>Loading…</p>}

      {msg.message_type === "image" && mediaUrl && (
        <div className={mediaShell}>
          <img
            src={mediaUrl}
            alt={`${name} (use Download if it does not show)`}
            className="max-h-40 rounded-md object-cover w-full"
          />
          <button
            type="button"
            className="chat-action-link text-xs underline mt-1 cursor-pointer bg-transparent border-0 p-0 text-left"
            onClick={onDownload}
          >
            Download
          </button>
        </div>
      )}

      {msg.message_type === "video" && mediaUrl && (
        <div className={mediaShell}>
          <video controls className="max-h-48 w-full rounded-md" src={mediaUrl}>
            <track kind="captions" />
          </video>
        </div>
      )}

      {msg.message_type === "audio" && (
        <div className={mediaShell}>
          <p className="text-[10px] font-semibold uppercase tracking-wide opacity-70 mb-1">
            Voice message
          </p>
          {mediaUrl ? (
            <audio controls preload="metadata" className="w-full min-w-[200px] h-10" src={mediaUrl}>
              <track kind="captions" />
            </audio>
          ) : (
            !loading && (
              <p className="text-xs text-muted m-0">Playback unavailable — use Download.</p>
            )
          )}
          <button
            type="button"
            className="chat-action-link text-xs font-semibold underline mt-1 cursor-pointer bg-transparent border-0 p-0 text-left"
            onClick={onDownload}
          >
            Download audio
          </button>
        </div>
      )}

      {(msg.message_type === "document" || (failed && msg.attachment_url)) && (
        <div className={mediaShell}>
          <p className="text-xs font-medium truncate m-0" title={name}>
            📄 {name}
          </p>
          <div className="flex flex-wrap gap-2 mt-2">
            {isPdf && (
              <button
                type="button"
                className="chat-action-link text-xs font-semibold underline cursor-pointer bg-transparent border-0 p-0"
                onClick={onOpenPreview}
              >
                Open
              </button>
            )}
            <button
              type="button"
              className="chat-action-link text-xs font-semibold underline cursor-pointer bg-transparent border-0 p-0"
              onClick={onDownload}
            >
              Download
            </button>
          </div>
        </div>
      )}

      {failed && msg.message_type !== "document" && msg.message_type !== "audio" && (
        <button
          type="button"
          onClick={onDownload}
          className={`chat-action-link text-xs underline cursor-pointer bg-transparent border-0 p-0 text-left ${
            mine ? "text-white/90" : "text-[var(--color-forest)]"
          }`}
        >
          Download {name}
        </button>
      )}
    </div>
  );
}

type VoicePreview = {
  file: File;
  previewUrl: string;
};

type FilePreview = {
  file: File;
  name: string;
  previewUrl?: string;
  mediaKind?: ChatMessageType;
};

const chatComposerIconBtn =
  "chat-composer-icon shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-[var(--radius-md)] border border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-forest)] disabled:opacity-50 disabled:cursor-not-allowed";

const CHAT_MAX_CAMERA_VIDEO_SECONDS = 60;

function isMobileLikeDevice(): boolean {
  return (
    /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (typeof navigator.maxTouchPoints === "number" && navigator.maxTouchPoints > 1)
  );
}

type ChatCameraSessionProps = {
  mode: "photo" | "video";
  onClose: () => void;
  onCaptured: (file: File) => void;
};

function ChatCameraSession({ mode, onClose, onCaptured }: ChatCameraSessionProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordTimeoutRef = useRef<number | null>(null);
  const [recording, setRecording] = useState(false);
  const { enqueueSnackbar } = useSnackbar();

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (recordTimeoutRef.current !== null) {
      window.clearTimeout(recordTimeoutRef.current);
      recordTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const prevBodyOverflow = document.body.style.overflow;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyPaddingRight = document.body.style.paddingRight;
    const scrollbarGap = window.innerWidth - html.clientWidth;
    html.classList.add("chat-camera-open");
    document.body.style.overflow = "hidden";
    html.style.overflow = "hidden";
    if (scrollbarGap > 0) {
      document.body.style.paddingRight = `${scrollbarGap}px`;
    }
    return () => {
      html.classList.remove("chat-camera-open");
      document.body.style.overflow = prevBodyOverflow;
      html.style.overflow = prevHtmlOverflow;
      document.body.style.paddingRight = prevBodyPaddingRight;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        enqueueSnackbar("Camera not supported in this browser", { variant: "warning" });
        onClose();
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" } },
          audio: mode === "video",
        });
        if (cancelled) {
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
        enqueueSnackbar("Allow camera access to capture photos or videos", { variant: "warning" });
        onClose();
      }
    })();
    return () => {
      cancelled = true;
      recorderRef.current?.stop();
      stopStream();
    };
  }, [mode, onClose, enqueueSnackbar, stopStream]);

  const snapPhoto = () => {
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
        if (!blob) return;
        const file = new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        const err = validateChatFileClient(file);
        if (err) {
          enqueueSnackbar(err, { variant: "warning" });
          return;
        }
        onCaptured(file);
        onClose();
      },
      "image/jpeg",
      0.9,
    );
  };

  const stopVideoRecord = useCallback(() => {
    recorderRef.current?.stop();
    setRecording(false);
    if (recordTimeoutRef.current !== null) {
      window.clearTimeout(recordTimeoutRef.current);
      recordTimeoutRef.current = null;
    }
  }, []);

  const startVideoRecord = () => {
    const stream = streamRef.current;
    if (!stream) return;
    try {
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "video/webm" });
        if (blob.size < 1) {
          enqueueSnackbar("No video captured — try again", { variant: "warning" });
          return;
        }
        if (blob.size > CHAT_MAX_VIDEO_BYTES) {
          enqueueSnackbar("Video is too large (max 25 MB)", { variant: "warning" });
          return;
        }
        const ext = recorder.mimeType.includes("mp4") ? "mp4" : "webm";
        const file = new File([blob], `video-${Date.now()}.${ext}`, {
          type: recorder.mimeType || "video/webm",
        });
        const err = validateChatFileClient(file);
        if (err) {
          enqueueSnackbar(err, { variant: "warning" });
          return;
        }
        onCaptured(file);
        onClose();
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      recordTimeoutRef.current = window.setTimeout(() => {
        if (recorderRef.current?.state === "recording") stopVideoRecord();
      }, CHAT_MAX_CAMERA_VIDEO_SECONDS * 1000);
    } catch {
      enqueueSnackbar("Could not start video recording", { variant: "warning" });
    }
  };

  return createPortal(
    <div className="chat-camera-overlay" role="dialog" aria-modal aria-labelledby="chat-camera-title">
      <div className="chat-camera-shell">
        <p id="chat-camera-title" className="chat-camera-title m-0">
          {mode === "photo" ? "Take photo" : "Record video"}
        </p>
        <div className="chat-camera-stage">
          <video
            ref={videoRef}
            className="chat-camera-preview"
            playsInline
            muted={mode === "photo"}
          />
        </div>
        <div className="chat-camera-toolbar">
          <Button type="button" onClick={onClose}>
            Cancel
          </Button>
          {mode === "photo" ? (
            <Button type="button" variant="secondary" className="chat-camera-toolbar-alt" onClick={snapPhoto}>
              Capture photo
            </Button>
          ) : recording ? (
            <Button type="button" variant="danger" onClick={stopVideoRecord}>
              Stop recording
            </Button>
          ) : (
            <Button type="button" variant="secondary" className="chat-camera-toolbar-alt" onClick={startVideoRecord}>
              Start recording
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

const NO_MESSAGES: ChatMessage[] = [];

export default function BookingChatPanel({ bookingId }: Props) {
  const user = useAppSelector((s) => s.auth.user);
  const token = useAppSelector((s) => s.auth.access);
  const { data: latest = NO_MESSAGES, refetch } = useGetChatQuery(bookingId);
  const [loadOlder, { isFetching: loadingOlder }] = useLazyGetOlderChatQuery();
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const [reachedStart, setReachedStart] = useState(false);
  const stickToEnd = useRef(true);
  const lastTop = useRef(0);
  const listRef = useRef<HTMLDivElement>(null);
  const [sendChat, { isLoading: sending }] = useSendChatMutation();
  const [message, setMessage] = useState("");
  const [recording, setRecording] = useState(false);
  const [voicePreview, setVoicePreview] = useState<VoicePreview | null>(null);
  const [filePreview, setFilePreview] = useState<FilePreview | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStreamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraPhotoInputRef = useRef<HTMLInputElement>(null);
  const cameraVideoInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const cameraMenuRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const messageInputRef = useRef<HTMLTextAreaElement>(null);
  const [cameraMenuOpen, setCameraMenuOpen] = useState(false);
  const [cameraSession, setCameraSession] = useState<"photo" | "video" | null>(null);
  const { enqueueSnackbar } = useSnackbar();

  const refreshChat = useCallback(() => {
    refetch();
  }, [refetch]);

  useEffect(() => {
    if (!bookingId || !token) return;
    const ws = openLiveSocket(`/ws/chat/${bookingId}/`, token);
    ws.onmessage = () => refreshChat();
    return () => ws.close();
  }, [bookingId, token, refreshChat]);

  // Keep messages already seen: the server sends only the newest page.
  useEffect(() => {
    setChat([]);
    setReachedStart(false);
    stickToEnd.current = true;
  }, [bookingId]);
  useEffect(() => {
    setChat((seen) => mergeMessages(seen, latest));
  }, [latest]);

  // Stay at the newest message, also when photos and videos finish loading and grow the list.
  useEffect(() => {
    const box = scrollRef.current;
    const list = listRef.current;
    if (!box || !list) return;
    const toEnd = () => {
      if (stickToEnd.current) box.scrollTop = box.scrollHeight;
    };
    toEnd();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(toEnd);
    observer.observe(list);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  const showOlder = async () => {
    const box = scrollRef.current;
    try {
      const page = await loadOlder({ bookingId, before: chat[0].id }).unwrap();
      const fromEnd = box ? box.scrollHeight - box.scrollTop : 0;
      stickToEnd.current = false;
      setChat((seen) => mergeMessages(page, seen));
      setReachedStart(page.length < CHAT_PAGE_SIZE);
      requestAnimationFrame(() => {
        if (box) box.scrollTop = box.scrollHeight - fromEnd;
      });
    } catch {
      enqueueSnackbar("Could not load older messages", { variant: "error" });
    }
  };

  const resizeMessageInput = useCallback(() => {
    const el = messageInputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, []);

  useEffect(() => {
    resizeMessageInput();
  }, [message, resizeMessageInput]);

  const clearVoicePreview = useCallback(() => {
    setVoicePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  }, []);

  const sendPayload = async (body: string, file?: File) => {
    try {
      await sendChat({ bookingId, body, file }).unwrap();
      stickToEnd.current = true;
      setMessage("");
      if (messageInputRef.current) {
        messageInputRef.current.style.height = "auto";
      }
      clearVoicePreview();
      clearFilePreview();
      refreshChat();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not send", { variant: "error" });
    }
  };

  const clearFilePreview = useCallback(() => {
    setFilePreview((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
    if (fileInputRef.current) fileInputRef.current.value = "";
    if (cameraPhotoInputRef.current) cameraPhotoInputRef.current.value = "";
    if (cameraVideoInputRef.current) cameraVideoInputRef.current.value = "";
    if (galleryInputRef.current) galleryInputRef.current.value = "";
  }, []);

  const stageAttachmentFile = useCallback(
    (file: File) => {
      if (voicePreview) {
        enqueueSnackbar("Discard the voice note before attaching media", { variant: "info" });
        return;
      }
      const err = validateChatFileClient(file);
      if (err) {
        enqueueSnackbar(err, { variant: "warning" });
        return;
      }
      const mediaKind = classifyChatFile(file) ?? undefined;
      const previewUrl =
        mediaKind === "image" || mediaKind === "video" ? URL.createObjectURL(file) : undefined;
      setFilePreview((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return { file, name: file.name, previewUrl, mediaKind };
      });
    },
    [voicePreview, enqueueSnackbar],
  );

  const onFilePicked = (file: File | null) => {
    if (!file) return;
    stageAttachmentFile(file);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const onCameraFilePicked = (file: File | null, input: "photo" | "video") => {
    if (!file) return;
    stageAttachmentFile(file);
    if (input === "photo" && cameraPhotoInputRef.current) cameraPhotoInputRef.current.value = "";
    if (input === "video" && cameraVideoInputRef.current) cameraVideoInputRef.current.value = "";
  };

  const openPhotoCapture = () => {
    if (voicePreview || recording) {
      enqueueSnackbar("Finish or discard voice recording first", { variant: "info" });
      return;
    }
    setCameraMenuOpen(false);
    if (isMobileLikeDevice()) {
      cameraPhotoInputRef.current?.click();
    } else {
      setCameraSession("photo");
    }
  };

  const openVideoCapture = () => {
    if (voicePreview || recording) {
      enqueueSnackbar("Finish or discard voice recording first", { variant: "info" });
      return;
    }
    setCameraMenuOpen(false);
    if (isMobileLikeDevice()) {
      cameraVideoInputRef.current?.click();
    } else {
      setCameraSession("video");
    }
  };

  const openGallery = () => {
    if (voicePreview || recording) {
      enqueueSnackbar("Finish or discard voice recording first", { variant: "info" });
      return;
    }
    setCameraMenuOpen(false);
    galleryInputRef.current?.click();
  };

  useEffect(() => {
    if (!cameraMenuOpen) return;
    const onPointer = (e: MouseEvent) => {
      const root = cameraMenuRef.current;
      if (root && !root.contains(e.target as Node)) setCameraMenuOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [cameraMenuOpen]);

  const canSend =
    Boolean(message.trim()) || voicePreview !== null || filePreview !== null;

  const showAttachIcons = !canSend;

  useEffect(() => {
    if (canSend) setCameraMenuOpen(false);
  }, [canSend]);

  const handleSend = async () => {
    if (!canSend || sending) return;
    if (voicePreview) {
      await sendPayload(message.trim(), voicePreview.file);
    } else if (filePreview) {
      await sendPayload(message.trim(), filePreview.file);
    } else if (message.trim()) {
      await sendPayload(message.trim());
    }
  };

  const onComposerAction = () => {
    if (canSend) {
      void handleSend();
    } else if (recording) {
      stopRecording();
    } else {
      void startRecording();
    }
  };

  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    setRecording(false);
  }, []);

  const startRecording = async () => {
    if (voicePreview) {
      enqueueSnackbar("Send or discard the current voice note first", { variant: "info" });
      return;
    }
    if (filePreview) {
      enqueueSnackbar("Send or remove the attachment before recording", { variant: "info" });
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      enqueueSnackbar("Microphone not supported in this browser", { variant: "warning" });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 1) {
          enqueueSnackbar("No audio captured — try again", { variant: "warning" });
          return;
        }
        if (blob.size > 5 * 1024 * 1024) {
          enqueueSnackbar("Voice note too large (max 5 MB)", { variant: "warning" });
          return;
        }
        const ext = recorder.mimeType.includes("ogg") ? "ogg" : "webm";
        const file = new File([blob], `voice-${Date.now()}.${ext}`, {
          type: recorder.mimeType || "audio/webm",
        });
        const previewUrl = URL.createObjectURL(blob);
        setVoicePreview({ file, previewUrl });
      };
      recorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      window.setTimeout(() => {
        if (recorderRef.current?.state === "recording") stopRecording();
      }, CHAT_MAX_VOICE_SECONDS * 1000);
    } catch {
      enqueueSnackbar("Allow microphone access to send voice notes", { variant: "warning" });
    }
  };

  const isMine = (m: ChatMessage) =>
    m.sender_name === user?.full_name ||
    m.sender_name === user?.email ||
    m.sender_name === `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();

  return (
    <>
      <h3 className="font-semibold mb-3">Chat</h3>
      <p className="text-[10px] text-muted mb-2">
        Text, camera photos/videos, PDFs, documents, and voice notes (customer ↔ mechanic).
      </p>
      <div
        ref={scrollRef}
        className="flex-1 overflow-y-auto text-sm mb-3 pr-1 min-h-0"
        onScroll={(e) => {
          const box = e.currentTarget;
          // Only the reader moving up lets go of the end; photos growing the list do not.
          if (box.scrollHeight - box.scrollTop - box.clientHeight < 40) stickToEnd.current = true;
          else if (box.scrollTop < lastTop.current) stickToEnd.current = false;
          lastTop.current = box.scrollTop;
        }}
      >
       <div ref={listRef} className="space-y-2">
        {chat.length >= CHAT_PAGE_SIZE && !reachedStart && (
          <div className="text-center">
            <Button
              type="button"
              variant="ghost"
              className="text-xs"
              disabled={loadingOlder}
              onClick={showOlder}
            >
              {loadingOlder ? "Loading…" : "Show older messages"}
            </Button>
          </div>
        )}
        {chat.length === 0 && (
          <p className="text-sm text-muted py-8 text-center">No messages yet. Say hello!</p>
        )}
        {chat.map((m) => {
          const mine = isMine(m);
          const hasMedia = m.message_type && m.message_type !== "text";
          return (
            <div key={m.id} className={`flex min-w-0 w-full ${mine ? "justify-end" : "justify-start"}`}>
              <div
                className={`max-w-[85%] min-w-0 rounded-2xl px-3 py-2 ${
                  mine
                    ? "bg-[var(--color-forest)] text-white rounded-br-md"
                    : "bg-[var(--color-border)]/40 rounded-bl-md"
                }`}
              >
                {!mine && <p className="text-[10px] opacity-70 mb-0.5">{m.sender_name}</p>}
                {hasMedia ? (
                  <ChatAttachmentBubble msg={m} bookingId={bookingId} mine={mine} />
                ) : (
                  <p className="chat-bubble-text m-0 whitespace-pre-wrap">{m.body}</p>
                )}
              </div>
            </div>
          );
        })}
       </div>
      </div>

      {voicePreview && (
        <div className="mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 space-y-2">
          <p className="text-xs font-medium m-0">Listen before sending</p>
          <audio controls className="w-full" src={voicePreview.previewUrl}>
            <track kind="captions" />
          </audio>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" className="text-xs" onClick={clearVoicePreview}>
              Discard
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              onClick={() => {
                clearVoicePreview();
                startRecording();
              }}
            >
              Record again
            </Button>
          </div>
        </div>
      )}

      {filePreview && (
        <div className="mb-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] p-3 space-y-2">
          {filePreview.mediaKind === "image" && filePreview.previewUrl && (
            <img
              src={filePreview.previewUrl}
              alt="Attachment preview"
              className="max-h-36 w-full rounded-lg object-contain bg-black/5"
            />
          )}
          {filePreview.mediaKind === "video" && filePreview.previewUrl && (
            <video
              src={filePreview.previewUrl}
              controls
              className="max-h-36 w-full rounded-lg bg-black/5"
            >
              <track kind="captions" />
            </video>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium m-0 truncate" title={filePreview.name}>
              {filePreview.mediaKind === "video"
                ? "🎥"
                : filePreview.mediaKind === "image"
                  ? "🖼"
                  : "📄"}{" "}
              {filePreview.name}
            </p>
            <Button type="button" variant="secondary" className="text-xs" onClick={clearFilePreview}>
              Remove
            </Button>
          </div>
        </div>
      )}

      {cameraSession && (
        <ChatCameraSession
          mode={cameraSession}
          onClose={() => setCameraSession(null)}
          onCaptured={stageAttachmentFile}
        />
      )}

      <form
        className="flex gap-2 items-end shrink-0 min-w-0"
        onSubmit={async (e) => {
          e.preventDefault();
          await handleSend();
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.doc,.docx,.xls,.xlsx,.txt,audio/*"
          className="hidden"
          onChange={(e) => onFilePicked(e.target.files?.[0] ?? null)}
        />
        <input
          ref={cameraPhotoInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          onChange={(e) => onCameraFilePicked(e.target.files?.[0] ?? null, "photo")}
        />
        <input
          ref={cameraVideoInputRef}
          type="file"
          accept="video/*"
          capture="environment"
          className="hidden"
          onChange={(e) => onCameraFilePicked(e.target.files?.[0] ?? null, "video")}
        />
        <input
          ref={galleryInputRef}
          type="file"
          accept="image/*,video/*,.heic,.heif,.mov"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0] ?? null;
            if (file) stageAttachmentFile(file);
            if (galleryInputRef.current) galleryInputRef.current.value = "";
          }}
        />
        <label className="sr-only" htmlFor="chat-message">
          Message
        </label>
        <textarea
          id="chat-message"
          ref={messageInputRef}
          rows={1}
          className="ui-field chat-message-input flex-1 min-w-0 resize-none"
          value={message}
          disabled={sending || recording}
          onChange={(e) => setMessage(e.target.value)}
          onInput={resizeMessageInput}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              if (canSend && !sending) void handleSend();
            }
          }}
          placeholder="Message…"
          aria-describedby="chat-message-hint"
        />
        {showAttachIcons && (
          <>
            <button
              type="button"
              className={chatComposerIconBtn}
              disabled={sending || recording}
              aria-label="Attach document"
              title="Attach document"
              onClick={() => fileInputRef.current?.click()}
            >
              <DescriptionOutlined aria-hidden />
            </button>
            <div ref={cameraMenuRef} className="relative shrink-0">
              <button
                type="button"
                className={chatComposerIconBtn}
                disabled={sending || recording || Boolean(voicePreview)}
                aria-label="Camera"
                aria-expanded={cameraMenuOpen}
                aria-haspopup="menu"
                title="Camera — photo or video"
                onClick={() => setCameraMenuOpen((open) => !open)}
              >
                <CameraAltOutlined aria-hidden />
              </button>
              {cameraMenuOpen && (
                <div className="chat-camera-menu" role="menu">
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-camera-menu__item"
                    onClick={openPhotoCapture}
                  >
                    Take photo
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-camera-menu__item"
                    onClick={openVideoCapture}
                  >
                    Record video
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    className="chat-camera-menu__item"
                    onClick={openGallery}
                  >
                    Choose from gallery
                  </button>
                </div>
              )}
            </div>
          </>
        )}
        <button
          type="button"
          className={`${chatComposerIconBtn} ${canSend ? "chat-composer-icon--send" : ""} ${
            recording ? "ring-2 ring-red-500" : ""
          }`}
          disabled={sending}
          aria-label={
            canSend ? "Send message" : recording ? "Stop recording" : "Record voice message"
          }
          title={canSend ? "Send" : recording ? "Stop recording" : "Voice message"}
          onClick={onComposerAction}
        >
          {canSend ? (
            <SendRounded aria-hidden />
          ) : recording ? (
            <StopRounded aria-hidden />
          ) : (
            <MicNoneOutlined aria-hidden />
          )}
        </button>
      </form>
      <p id="chat-message-hint" className="text-[10px] text-muted m-0 mt-1.5 shrink-0">
        Enter to send · Shift+Enter for new line
      </p>
    </>
  );
}