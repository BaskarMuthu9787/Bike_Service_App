import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button } from "./ui";

type MediaPreviewOverlayProps = {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
};

export default function MediaPreviewOverlay({
  title,
  onClose,
  children,
  footer,
}: MediaPreviewOverlayProps) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  return createPortal(
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="relative flex w-full max-w-[min(100%,48rem)] max-h-[min(92dvh,800px)] min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <p className="shrink-0 truncate border-b border-[var(--color-border)] px-4 py-2.5 text-sm font-semibold">
          {title}
        </p>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black/90 p-2">
          {children}
        </div>
        <div className="shrink-0 flex justify-end gap-2 border-t border-[var(--color-border)] px-4 py-3">
          {footer ?? (
            <Button type="button" variant="secondary" onClick={onClose}>
              Close
            </Button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}