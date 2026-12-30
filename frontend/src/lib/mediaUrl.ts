/** Resolve booking/media paths from API (local /media/ or MinIO signed URL). */
export function resolveMediaUrl(file: string | null | undefined): string | null {
  if (!file) return null;
  if (/^https?:\/\//i.test(file)) return file;
  const apiBase = import.meta.env.VITE_API_URL || "/api/v1";
  const origin = apiBase.replace(/\/api\/v1\/?$/, "") || "";
  const path = file.startsWith("/") ? file : `/${file}`;
  return `${origin}${path}`;
}

/** Browsers refuse "video/quicktime", but usually play the same iPhone file as MP4. */
export function playableBlob(blob: Blob): Blob {
  return blob.type === "video/quicktime" ? new Blob([blob], { type: "video/mp4" }) : blob;
}

export function bookingMediaDownloadPath(bookingId: number, mediaId: number): string {
  const base = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
  return `${base}/bookings/${bookingId}/media/${mediaId}/download/`;
}

export function chatAttachmentDownloadPath(bookingId: number, messageId: number, download = false): string {
  const base = (import.meta.env.VITE_API_URL || "/api/v1").replace(/\/$/, "");
  const q = download ? "?download=1" : "";
  return `${base}/chat/${bookingId}/messages/${messageId}/download/${q}`;
}

export async function downloadAuthenticatedFile(
  url: string,
  accessToken: string | null,
  filename: string,
): Promise<void> {
  if (!accessToken) throw new Error("Please sign in again");
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!res.ok) {
    let detail = `Download failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) detail = String(data.detail);
    } catch {
      /* ignore */
    }
    throw new Error(detail);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objectUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objectUrl);
}