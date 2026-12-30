/** Keep in sync with backend/apps/chat/media_limits.py */

import { mediaKindFromName } from "./fileKind";

export const CHAT_MAX_IMAGE_BYTES = 10 * 1024 * 1024;
export const CHAT_MAX_VIDEO_BYTES = 25 * 1024 * 1024;
export const CHAT_MAX_PDF_BYTES = 10 * 1024 * 1024;
export const CHAT_MAX_AUDIO_BYTES = 5 * 1024 * 1024;
export const CHAT_MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const CHAT_MAX_VOICE_SECONDS = 180;

export type ChatMessageType = "text" | "image" | "video" | "audio" | "document";

const DOC_EXT = /\.(pdf|docx?|xlsx?|txt)$/i;

export function classifyChatFile(file: File): ChatMessageType | null {
  if (DOC_EXT.test(file.name)) return "document";
  if (file.type.startsWith("image/")) return "image";
  if (file.type.startsWith("video/")) return "video";
  if (file.type.startsWith("audio/")) return "audio";
  if (file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")) return "document";
  if (
    [
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "text/plain",
    ].includes(file.type) ||
    /\.(docx?|xlsx?|txt)$/i.test(file.name)
  ) {
    return "document";
  }
  return mediaKindFromName(file.name);
}

export function maxBytesForChatKind(kind: ChatMessageType): number {
  if (kind === "video") return CHAT_MAX_VIDEO_BYTES;
  if (kind === "audio") return CHAT_MAX_AUDIO_BYTES;
  if (kind === "document") return CHAT_MAX_DOCUMENT_BYTES;
  return CHAT_MAX_IMAGE_BYTES;
}

export function validateChatFileClient(file: File): string | null {
  const kind = classifyChatFile(file);
  if (!kind) return "Unsupported file. Use image, video, audio, PDF, or document.";
  const cap = maxBytesForChatKind(kind);
  if (file.size > cap) return `File is too large (max ${Math.round(cap / (1024 * 1024))} MB for ${kind}).`;
  return null;
}