/** Keep in sync with backend/apps/core/file_kinds.py */

const IMAGE = /\.(jpe?g|png|gif|webp|bmp|heic|heif)$/i;
const VIDEO = /\.(mp4|mov|m4v|webm|mkv|3gp)$/i;

/** For files without a type: many computers do not recognise iPhone .MOV and .HEIC files. */
export function mediaKindFromName(name: string): "image" | "video" | null {
  if (IMAGE.test(name)) return "image";
  if (VIDEO.test(name)) return "video";
  return null;
}
