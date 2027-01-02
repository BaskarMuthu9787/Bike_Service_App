import { useId } from "react";
import { useSnackbar } from "notistack";
import { useAuthMediaUrl } from "../hooks/useAuthMediaUrl";
import { apiErrorDetail } from "../lib/apiError";

const base = () => (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");

export const carPartPhotoPath = (bookingId: number, partId: number, kind: "photo" | "bill-photo") =>
  `${base()}/bookings/${bookingId}/car-parts/${partId}/${kind}/`;

export const showroomPhotoPath = (partId: number, kind: "photo" | "bill-photo") =>
  `${base()}/car-showroom/parts/${partId}/${kind}/`;

/** A photo that only signed-in people on the job may see. Click it for the full size. */
export function PrivatePhoto({ path, alt }: { path: string; alt: string }) {
  const { url, failed } = useAuthMediaUrl(path);
  if (failed) return <span className="text-sm text-muted">Photo could not be loaded</span>;
  if (!url) return <span className="block h-24 w-32 rounded-lg bg-[var(--color-surface-muted)]" aria-label="Loading photo" />;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <img src={url} alt={alt} className="h-24 w-32 rounded-lg border border-[var(--color-border)] object-cover" />
    </a>
  );
}

/** Takes a photo with the phone's camera, or chooses one. */
export function AddPhoto({ label, busy, onPick }: { label: string; busy?: boolean; onPick: (photo: File) => Promise<unknown> }) {
  const id = useId();
  const { enqueueSnackbar } = useSnackbar();
  return (
    <label htmlFor={id} className="ui-btn ui-btn-secondary cursor-pointer text-sm focus-within:outline focus-within:outline-2">
      {busy ? "Sending…" : label}
      <input
        id={id}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        className="sr-only"
        disabled={busy}
        onChange={async (e) => {
          const photo = e.target.files?.[0];
          e.target.value = "";
          if (!photo) return;
          try {
            await onPick(photo);
            enqueueSnackbar("Photo saved", { variant: "success" });
          } catch (err) {
            enqueueSnackbar(apiErrorDetail(err, "Could not save the photo"), { variant: "error" });
          }
        }}
      />
    </label>
  );
}
