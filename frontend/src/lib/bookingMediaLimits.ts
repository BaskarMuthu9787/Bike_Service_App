/** Keep in sync with backend/apps/bookings/media_limits.py */

import { mediaKindFromName } from "./fileKind";

export const BOOKING_MEDIA_MAX_FILES = 8;
export const BOOKING_MEDIA_MAX_TOTAL_BYTES = 50 * 1024 * 1024;
export const BOOKING_MEDIA_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const BOOKING_MEDIA_MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const BOOKING_MEDIA_MAX_PDF_BYTES = 10 * 1024 * 1024;

export type BookingMediaKind = "image" | "video" | "pdf";

export function classifyBookingMediaFile(file: File): BookingMediaKind | null {
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return "pdf";
  return mediaKindFromName(file.name);
}

export function maxBytesForBookingMediaKind(kind: BookingMediaKind): number {
  if (kind === "video") return BOOKING_MEDIA_MAX_VIDEO_BYTES;
  if (kind === "pdf") return BOOKING_MEDIA_MAX_PDF_BYTES;
  return BOOKING_MEDIA_MAX_IMAGE_BYTES;
}

export function formatMegabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(0)} MB`;
}