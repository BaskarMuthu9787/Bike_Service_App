import { useEffect, useId, useMemo, useRef, useState, type ChangeEvent } from "react";
import {
  BOOKING_MEDIA_MAX_FILES,
  BOOKING_MEDIA_MAX_TOTAL_BYTES,
  BOOKING_MEDIA_MAX_IMAGE_BYTES,
  BOOKING_MEDIA_MAX_VIDEO_BYTES,
  classifyBookingMediaFile,
  formatMegabytes,
  maxBytesForBookingMediaKind,
  type BookingMediaKind,
} from "../lib/bookingMediaLimits";
import MediaPreviewOverlay from "./MediaPreviewOverlay";
import BookingMediaCaptureModal from "./BookingMediaCaptureModal";
import { Button } from "./ui";

export type BookingMediaItem = {
  id: string;
  file: File;
  previewUrl: string;
  kind: BookingMediaKind;
};

function createMediaItem(file: File, kind: BookingMediaKind): BookingMediaItem {
  return {
    id: `${file.name}-${file.size}-${file.lastModified}-${crypto.randomUUID()}`,
    file,
    previewUrl: kind === "pdf" ? "" : URL.createObjectURL(file),
    kind,
  };
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function totalBytes(items: BookingMediaItem[]) {
  return items.reduce((sum, m) => sum + m.file.size, 0);
}

type BookingMediaUploadProps = {
  items: BookingMediaItem[];
  onItemsChange: (items: BookingMediaItem[]) => void;
  maxFiles?: number;
  onNotify?: (message: string, variant?: "warning" | "error" | "info") => void;
};

export function getBookingMediaFiles(items: BookingMediaItem[]): File[] {
  return items.map((m) => m.file);
}

export function validateBookingMediaItems(items: BookingMediaItem[]): string | null {
  if (items.length > BOOKING_MEDIA_MAX_FILES) {
    return `You can attach at most ${BOOKING_MEDIA_MAX_FILES} files.`;
  }
  let total = 0;
  for (const item of items) {
    const cap = maxBytesForBookingMediaKind(item.kind);
    if (item.file.size > cap) {
      return `"${item.file.name}" exceeds the ${formatMegabytes(cap)} limit for ${item.kind} files.`;
    }
    total += item.file.size;
  }
  if (total > BOOKING_MEDIA_MAX_TOTAL_BYTES) {
    return `Total attachment size is ${formatBytes(total)}. Maximum together is ${formatMegabytes(BOOKING_MEDIA_MAX_TOTAL_BYTES)}.`;
  }
  return null;
}

export default function BookingMediaUpload({
  items,
  onItemsChange,
  maxFiles = BOOKING_MEDIA_MAX_FILES,
  onNotify,
}: BookingMediaUploadProps) {
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef(items);
  const [viewing, setViewing] = useState<BookingMediaItem | null>(null);
  const [inlineAlert, setInlineAlert] = useState<string | null>(null);
  const [captureMode, setCaptureMode] = useState<"photo" | "video" | null>(null);

  itemsRef.current = items;

  const usedBytes = useMemo(() => totalBytes(items), [items]);
  const totalPct = Math.min(100, Math.round((usedBytes / BOOKING_MEDIA_MAX_TOTAL_BYTES) * 100));
  const atLimit = items.length >= maxFiles;

  useEffect(() => {
    return () => {
      itemsRef.current.forEach((m) => {
        if (m.previewUrl) URL.revokeObjectURL(m.previewUrl);
      });
    };
  }, []);

  const notify = (message: string, variant: "warning" | "error" | "info" = "warning") => {
    setInlineAlert(message);
    onNotify?.(message, variant);
  };

  const tryAcceptFile = (
    file: File,
    accepted: BookingMediaItem[],
    runningTotal: number,
    skipped: string[],
  ) => {
    const kind = classifyBookingMediaFile(file);
    if (!kind) {
      skipped.push(`"${file.name}" is not an image, video, or PDF.`);
      return runningTotal;
    }

    const cap = maxBytesForBookingMediaKind(kind);
    if (file.size > cap) {
      skipped.push(
        `"${file.name}" is ${formatBytes(file.size)} (max ${formatMegabytes(cap)} per ${kind}).`,
      );
      return runningTotal;
    }

    if (runningTotal + file.size > BOOKING_MEDIA_MAX_TOTAL_BYTES) {
      skipped.push(
        `"${file.name}" would exceed the ${formatMegabytes(BOOKING_MEDIA_MAX_TOTAL_BYTES)} total limit.`,
      );
      return runningTotal;
    }

    accepted.push(createMediaItem(file, kind));
    return runningTotal + file.size;
  };

  const addFiles = (fileList: FileList | File[] | null) => {
    if (!fileList || ("length" in fileList && fileList.length === 0)) return;
    setInlineAlert(null);

    const accepted: BookingMediaItem[] = [];
    let runningTotal = usedBytes;
    const skipped: string[] = [];
    const files = Array.isArray(fileList) ? fileList : Array.from(fileList);

    for (const file of files) {
      if (items.length + accepted.length >= maxFiles) {
        skipped.push(`Only ${maxFiles} files allowed — extra files were skipped.`);
        break;
      }
      runningTotal = tryAcceptFile(file, accepted, runningTotal, skipped);
    }

    if (accepted.length) onItemsChange([...items, ...accepted]);
    if (skipped.length) notify(skipped.join(" "));
    if (inputRef.current) inputRef.current.value = "";
  };

  const removeItem = (id: string) => {
    const target = items.find((m) => m.id === id);
    if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
    onItemsChange(items.filter((m) => m.id !== id));
    if (viewing?.id === id) setViewing(null);
    setInlineAlert(null);
  };

  const onInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    addFiles(e.target.files);
  };

  const openPdf = (item: BookingMediaItem) => {
    const url = URL.createObjectURL(item.file);
    window.open(url, "_blank", "noopener,noreferrer");
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  const startCapture = (mode: "photo" | "video") => {
    if (items.length >= maxFiles) {
      notify(`Maximum ${maxFiles} files reached. Delete one to add a capture.`, "warning");
      return;
    }
    setCaptureMode(mode);
  };

  return (
    <>
      <section
        className="booking-media-upload rounded-xl border-2 border-dashed border-[var(--color-amber)]/55 bg-gradient-to-br from-[var(--color-amber)]/[0.08] to-[var(--color-forest)]/[0.06] p-4 sm:p-5"
        aria-labelledby={`${inputId}-legend`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3 mb-3">
          <div>
            <h3 id={`${inputId}-legend`} className="text-sm font-semibold">
              Photos / video / PDF <span className="font-normal text-muted">(optional)</span>
            </h3>
            <p className="text-xs text-muted mt-0.5 leading-relaxed">
              Up to {maxFiles} files, multiple selection OK. Per file: photos/PDF ≤{" "}
              {formatMegabytes(BOOKING_MEDIA_MAX_IMAGE_BYTES)}, video ≤{" "}
              {formatMegabytes(BOOKING_MEDIA_MAX_VIDEO_BYTES)}. Total ≤{" "}
              {formatMegabytes(BOOKING_MEDIA_MAX_TOTAL_BYTES)}.
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-[var(--color-forest)]/12 px-2.5 py-0.5 text-xs font-semibold text-[var(--color-forest)]">
            {items.length} / {maxFiles}
          </span>
        </div>

        <div className="mb-3">
          <div className="flex justify-between text-xs text-muted mb-1">
            <span>Total size</span>
            <span className={usedBytes > BOOKING_MEDIA_MAX_TOTAL_BYTES ? "text-red-600 font-semibold" : ""}>
              {formatBytes(usedBytes)} / {formatMegabytes(BOOKING_MEDIA_MAX_TOTAL_BYTES)}
            </span>
          </div>
          <div
            className="h-1.5 rounded-full bg-black/10 overflow-hidden"
            role="progressbar"
            aria-valuenow={totalPct}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label="Attachment size used"
          >
            <div
              className={`h-full rounded-full transition-all ${
                totalPct >= 95 ? "bg-red-500" : totalPct >= 75 ? "bg-[var(--color-amber)]" : "bg-[var(--color-forest)]"
              }`}
              style={{ width: `${totalPct}%` }}
            />
          </div>
        </div>

        {inlineAlert && (
          <p className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-[var(--color-ink)] dark:text-[var(--color-sand)]">
            {inlineAlert}
          </p>
        )}

        <input
          ref={inputRef}
          id={inputId}
          type="file"
          multiple
          accept="image/*,video/*,application/pdf,.pdf,.heic,.heif,.mov"
          className="sr-only"
          disabled={atLimit || usedBytes >= BOOKING_MEDIA_MAX_TOTAL_BYTES}
          onChange={onInputChange}
        />

        {!atLimit && usedBytes < BOOKING_MEDIA_MAX_TOTAL_BYTES && (
          <div className="mb-4 space-y-2">
            <label
              htmlFor={inputId}
              className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)]/80 px-4 py-6 text-center transition hover:border-[var(--color-leaf)] hover:bg-[var(--color-surface)]"
            >
              <span className="text-2xl" aria-hidden>
                📷
              </span>
              <span className="text-sm font-semibold text-[var(--color-forest)]">Choose photos, video, or PDF</span>
              <span className="text-xs text-muted">Select multiple files at once</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => startCapture("photo")}>
                Take photo
              </Button>
              <Button type="button" variant="secondary" onClick={() => startCapture("video")}>
                Record video
              </Button>
            </div>
          </div>
        )}

        {items.length > 0 && (
          <ul className="grid gap-3 sm:grid-cols-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5 shadow-sm"
              >
                <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/5">
                  {item.kind === "image" && item.previewUrl ? (
                    <img src={item.previewUrl} alt="" className="h-full w-full object-cover" />
                  ) : item.kind === "video" && item.previewUrl ? (
                    <>
                      <video
                        src={item.previewUrl}
                        className="h-full w-full object-cover"
                        muted
                        playsInline
                        preload="metadata"
                      />
                      <span
                        className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 text-white text-lg"
                        aria-hidden
                      >
                        ▶
                      </span>
                    </>
                  ) : (
                    <span className="text-2xl" aria-hidden title="PDF document">
                      📄
                    </span>
                  )}
                </div>
                <div className="min-w-0 flex-1 flex flex-col justify-center gap-1.5">
                  <p className="truncate text-sm font-medium" title={item.file.name}>
                    {item.file.name}
                  </p>
                  <p className="text-xs text-muted capitalize">
                    {item.kind} · {formatBytes(item.file.size)}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    <Button
                      type="button"
                      variant="secondary"
                      className="!px-2.5 !py-1 text-xs"
                      onClick={() => (item.kind === "pdf" ? openPdf(item) : setViewing(item))}
                    >
                      View
                    </Button>
                    <Button
                      type="button"
                      variant="danger"
                      className="!px-2.5 !py-1 text-xs"
                      onClick={() => removeItem(item.id)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {atLimit && (
          <p className="text-xs text-muted">Maximum file count reached. Delete one to add more.</p>
        )}
        {!atLimit && usedBytes >= BOOKING_MEDIA_MAX_TOTAL_BYTES && (
          <p className="text-xs text-muted">Total size limit reached. Delete a file to add another.</p>
        )}
      </section>

      {viewing && viewing.kind !== "pdf" && (
        <MediaPreviewOverlay
          title={viewing.file.name}
          onClose={() => setViewing(null)}
          footer={
            <>
              <Button type="button" variant="secondary" onClick={() => setViewing(null)}>
                Close
              </Button>
              <Button type="button" variant="danger" onClick={() => removeItem(viewing.id)}>
                Delete
              </Button>
            </>
          }
        >
          {viewing.kind === "image" ? (
            <img
              src={viewing.previewUrl}
              alt={viewing.file.name}
              className="max-h-[min(78dvh,720px)] w-auto max-w-full object-contain"
            />
          ) : (
            <video
              src={viewing.previewUrl}
              className="max-h-[min(78dvh,720px)] max-w-full"
              controls
              autoPlay
              playsInline
            />
          )}
        </MediaPreviewOverlay>
      )}

      {captureMode && (
        <BookingMediaCaptureModal
          mode={captureMode}
          onClose={() => setCaptureMode(null)}
          onCaptured={(file) => {
            addFiles([file]);
            setCaptureMode(null);
          }}
        />
      )}
    </>
  );
}
