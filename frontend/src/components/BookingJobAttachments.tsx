import { useState } from "react";
import { useSnackbar } from "notistack";
import { useAuthMediaUrl } from "../hooks/useAuthMediaUrl";
import { useAppSelector } from "../hooks/redux";
import { mediaKindFromName } from "../lib/fileKind";
import { bookingMediaDownloadPath, downloadAuthenticatedFile } from "../lib/mediaUrl";
import type { BookingMediaRow } from "../types";
import MediaPreviewOverlay from "./MediaPreviewOverlay";
import { Button, Card } from "./ui";

type Kind = "image" | "video" | "pdf" | "file";

function kindOf(name: string): Kind {
  return name.toLowerCase().endsWith(".pdf") ? "pdf" : (mediaKindFromName(name) ?? "file");
}

type BookingJobAttachmentsProps = {
  bookingId: number;
  media: BookingMediaRow[];
};

export default function BookingJobAttachments({ bookingId, media }: BookingJobAttachmentsProps) {
  const [preview, setPreview] = useState<BookingMediaRow | null>(null);

  if (media.length === 0) {
    return (
      <Card className="p-4 text-sm text-muted">No attachments uploaded for this job.</Card>
    );
  }

  const issue = media.filter((m) => m.media_type === "issue" || !m.media_type);
  const handover = media.filter((m) => m.media_type === "handover");
  const other = media.filter((m) => !issue.includes(m) && !handover.includes(m));
  const sections = [
    { title: "Photos & files from request", items: issue },
    { title: "Service photos", items: other },
    { title: "Handover photos", items: handover },
  ].filter((s) => s.items.length > 0);

  return (
    <>
      {sections.map((section) => (
        <Card key={section.title} className="overflow-hidden p-4 space-y-3 max-w-full">
          <p className="text-sm font-semibold">{section.title}</p>
          <ul className="grid gap-3 sm:grid-cols-2">
            {section.items.map((m) => (
              <AttachmentRow key={m.id} bookingId={bookingId} item={m} onPreview={setPreview} />
            ))}
          </ul>
        </Card>
      ))}
      {preview && (
        <AttachmentPreview bookingId={bookingId} item={preview} onClose={() => setPreview(null)} />
      )}
    </>
  );
}

function AttachmentRow({
  bookingId,
  item,
  onPreview,
}: {
  bookingId: number;
  item: BookingMediaRow;
  onPreview: (item: BookingMediaRow) => void;
}) {
  const token = useAppSelector((s) => s.auth.access);
  const { enqueueSnackbar } = useSnackbar();
  const [downloading, setDownloading] = useState(false);
  const [unreadable, setUnreadable] = useState(false);
  const name = item.filename || "attachment";
  const kind = kindOf(name);
  const path = bookingMediaDownloadPath(bookingId, item.id);
  // Videos load only when opened: they can be 25 MB each.
  const { url } = useAuthMediaUrl(kind === "image" ? path : null);

  const download = async () => {
    setDownloading(true);
    try {
      await downloadAuthenticatedFile(path, token, name);
    } catch (e) {
      enqueueSnackbar(e instanceof Error ? e.message : "Download failed", { variant: "error" });
    } finally {
      setDownloading(false);
    }
  };

  const icon = { image: "🖼", video: "▶", pdf: "📄", file: "📎" }[kind];

  return (
    <li className="flex gap-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5">
      <div className="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-md bg-black/5">
        {url && !unreadable ? (
          <img
            src={url}
            alt={name}
            className="h-full w-full object-cover"
            onError={() => setUnreadable(true)}
          />
        ) : (
          <span className="text-2xl" aria-hidden>
            {icon}
          </span>
        )}
      </div>
      <div className="min-w-0 flex-1 flex flex-col justify-center gap-1.5">
        <p className="truncate text-sm font-medium" title={name}>
          {name}
        </p>
        <p className="text-xs text-muted capitalize">{item.media_type.replace(/_/g, " ")}</p>
        <div className="flex flex-wrap gap-1.5">
          {kind !== "file" && !unreadable && (
            <Button
              type="button"
              variant="secondary"
              className="!px-2.5 !py-1 text-xs"
              onClick={() => onPreview(item)}
            >
              View
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            className="!px-2.5 !py-1 text-xs"
            disabled={downloading}
            onClick={download}
          >
            {downloading ? "…" : "Download"}
          </Button>
        </div>
      </div>
    </li>
  );
}

function AttachmentPreview({
  bookingId,
  item,
  onClose,
}: {
  bookingId: number;
  item: BookingMediaRow;
  onClose: () => void;
}) {
  const [unreadable, setUnreadable] = useState(false);
  const { url, failed } = useAuthMediaUrl(bookingMediaDownloadPath(bookingId, item.id));
  const name = item.filename || "attachment";
  const kind = kindOf(name);
  const size = "max-h-[min(78dvh,720px)] max-w-full";

  let body;
  if (failed || unreadable) {
    body = <p className="p-6 text-sm">This file cannot be shown here. Use Download instead.</p>;
  } else if (!url) {
    body = <p className="p-6 text-sm">Loading…</p>;
  } else if (kind === "pdf") {
    body = <iframe src={url} title={name} className="h-[70dvh] w-[min(90vw,900px)] bg-white" />;
  } else if (kind === "video") {
    body = (
      <video
        src={url}
        className={size}
        controls
        autoPlay
        playsInline
        onError={() => setUnreadable(true)}
      />
    );
  } else {
    body = (
      <img
        src={url}
        alt={name}
        className={`${size} w-auto object-contain`}
        onError={() => setUnreadable(true)}
      />
    );
  }

  return (
    <MediaPreviewOverlay title={name} onClose={onClose}>
      {body}
    </MediaPreviewOverlay>
  );
}
