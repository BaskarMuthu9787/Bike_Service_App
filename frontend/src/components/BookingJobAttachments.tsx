import { useState } from "react";
import { useSnackbar } from "notistack";
import { useAppSelector } from "../hooks/redux";
import {
  bookingMediaDownloadPath,
  downloadAuthenticatedFile,
  resolveMediaUrl,
} from "../lib/mediaUrl";
import MediaPreviewOverlay from "./MediaPreviewOverlay";
import { Button, Card } from "./ui";

export type BookingMediaRow = {
  id: number;
  file: string;
  media_type: string;
  caption?: string;
  created_at?: string;
};

function fileNameFromUrl(file: string) {
  const part = file.split("/").pop() || "attachment";
  try {
    return decodeURIComponent(part.split("?")[0]);
  } catch {
    return part;
  }
}

function guessKind(file: string, mediaType: string): "image" | "video" | "pdf" | "file" {
  const lower = file.toLowerCase();
  if (lower.includes(".pdf") || mediaType === "pdf") return "pdf";
  if (/\.(mp4|webm|mov|mkv)(\?|$)/.test(lower)) return "video";
  if (/\.(jpg|jpeg|png|gif|webp|bmp)(\?|$)/.test(lower) || mediaType === "issue") {
    if (/\.(mp4|webm|mov)/.test(lower)) return "video";
    if (lower.includes(".pdf")) return "pdf";
    if (/\.(jpg|jpeg|png|gif|webp)/.test(lower)) return "image";
  }
  return "file";
}

type BookingJobAttachmentsProps = {
  bookingId: number;
  media: BookingMediaRow[];
};

export default function BookingJobAttachments({ bookingId, media }: BookingJobAttachmentsProps) {
  const token = useAppSelector((s) => s.auth.access);
  const { enqueueSnackbar } = useSnackbar();
  const [preview, setPreview] = useState<{ url: string; kind: string; name: string } | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const issueMedia = media.filter((m) => m.media_type === "issue" || !m.media_type);
  const handoverMedia = media.filter((m) => m.media_type === "handover");
  const otherMedia = media.filter(
    (m) => m.media_type && m.media_type !== "issue" && m.media_type !== "handover",
  );

  const sections = [
    { title: "Photos & files from request", items: issueMedia },
    { title: "Service photos", items: otherMedia },
    { title: "Handover photos", items: handoverMedia },
  ].filter((s) => s.items.length > 0);

  if (media.length === 0) {
    return (
      <Card className="p-4 text-sm text-muted">No attachments uploaded for this job.</Card>
    );
  }

  const onDownload = async (m: BookingMediaRow) => {
    const name = fileNameFromUrl(m.file);
    setDownloadingId(m.id);
    try {
      await downloadAuthenticatedFile(bookingMediaDownloadPath(bookingId, m.id), token, name);
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : "Download failed", { variant: "error" });
    } finally {
      setDownloadingId(null);
    }
  };

  const onView = (m: BookingMediaRow) => {
    const url = resolveMediaUrl(m.file);
    if (!url) return;
    const kind = guessKind(m.file, m.media_type);
    const name = fileNameFromUrl(m.file);
    if (kind === "pdf") {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    setPreview({ url, kind, name });
  };

  return (
    <>
      {sections.map((section) => (
        <Card key={section.title} className="overflow-hidden p-4 space-y-3 max-w-full">
          <p className="text-sm font-semibold">{section.title}</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {section.items.map((m) => {
              const url = resolveMediaUrl(m.file);
              const kind = guessKind(m.file, m.media_type);
              const name = fileNameFromUrl(m.file);
              return (
                <li
                  key={m.id}
                  className="flex gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5"
                >
                  <div className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/5">
                    {kind === "image" && url ? (
                      <img src={url} alt="" className="h-full w-full object-cover" />
                    ) : kind === "video" && url ? (
                      <>
                        <video src={url} className="h-full w-full object-cover" muted playsInline preload="metadata" />
                        <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30 text-white text-lg">
                          ▶
                        </span>
                      </>
                    ) : (
                      <span className="text-2xl" aria-hidden>
                        {kind === "pdf" ? "📄" : "📎"}
                      </span>
                    )}
                  </div>
                  <div className="min-w-0 flex-1 flex flex-col justify-center gap-1.5">
                    <p className="truncate text-sm font-medium" title={name}>
                      {name}
                    </p>
                    <p className="text-xs text-muted capitalize">{m.media_type.replace(/_/g, " ")}</p>
                    <div className="flex flex-wrap gap-1.5">
                      <Button type="button" variant="secondary" className="!px-2.5 !py-1 text-xs" onClick={() => onView(m)}>
                        View
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className="!px-2.5 !py-1 text-xs"
                        disabled={downloadingId === m.id}
                        onClick={() => onDownload(m)}
                      >
                        {downloadingId === m.id ? "…" : "Download"}
                      </Button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      ))}

      {preview && preview.kind !== "pdf" && (
        <MediaPreviewOverlay title={preview.name} onClose={() => setPreview(null)}>
          {preview.kind === "image" ? (
            <img
              src={preview.url}
              alt={preview.name}
              className="max-h-[min(78dvh,720px)] w-auto max-w-full object-contain"
            />
          ) : (
            <video
              src={preview.url}
              className="max-h-[min(78dvh,720px)] max-w-full"
              controls
              autoPlay
              playsInline
            />
          )}
        </MediaPreviewOverlay>
      )}
    </>
  );
}