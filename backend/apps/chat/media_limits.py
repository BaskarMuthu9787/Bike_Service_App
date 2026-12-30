"""Chat attachment limits — align with frontend/src/lib/chatMediaLimits.ts"""

from __future__ import annotations

import mimetypes

from apps.core.file_kinds import media_kind_from_name

MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_VIDEO_BYTES = 25 * 1024 * 1024
MAX_PDF_BYTES = 10 * 1024 * 1024
MAX_AUDIO_BYTES = 5 * 1024 * 1024
MAX_DOCUMENT_BYTES = 10 * 1024 * 1024

ALLOWED_IMAGE_PREFIX = "image/"
ALLOWED_VIDEO_PREFIX = "video/"
ALLOWED_AUDIO_PREFIX = "audio/"
ALLOWED_PDF_TYPES = frozenset({"application/pdf"})
ALLOWED_DOC_TYPES = frozenset(
    {
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "text/plain",
    }
)


DOCUMENT_EXTENSIONS = (".pdf", ".doc", ".docx", ".xls", ".xlsx", ".txt")


def classify_chat_file(uploaded_file) -> str | None:
    content_type = (uploaded_file.content_type or "").lower()
    name = (uploaded_file.name or "").lower()
    if any(name.endswith(ext) for ext in DOCUMENT_EXTENSIONS):
        return "document"
    if content_type.startswith(ALLOWED_IMAGE_PREFIX):
        return "image"
    if content_type.startswith(ALLOWED_VIDEO_PREFIX):
        return "video"
    if content_type.startswith(ALLOWED_AUDIO_PREFIX):
        return "audio"
    if content_type in ALLOWED_PDF_TYPES or name.endswith(".pdf"):
        return "document"
    if content_type in ALLOWED_DOC_TYPES or name.endswith((".doc", ".docx", ".xls", ".xlsx", ".txt")):
        return "document"
    by_name = media_kind_from_name(name)
    if by_name:
        return by_name
    guessed, _ = mimetypes.guess_type(name)
    if guessed:
        if guessed.startswith(ALLOWED_IMAGE_PREFIX):
            return "image"
        if guessed.startswith(ALLOWED_VIDEO_PREFIX):
            return "video"
        if guessed.startswith(ALLOWED_AUDIO_PREFIX):
            return "audio"
        if guessed == "application/pdf":
            return "document"
    return None


def _max_bytes(kind: str) -> int:
    if kind == "video":
        return MAX_VIDEO_BYTES
    if kind == "audio":
        return MAX_AUDIO_BYTES
    if kind == "document":
        return MAX_DOCUMENT_BYTES
    return MAX_IMAGE_BYTES


def _mb(n: int) -> int:
    return max(n // (1024 * 1024), 1)


def validate_chat_attachment(uploaded_file) -> str:
    kind = classify_chat_file(uploaded_file)
    if not kind:
        raise ValueError(
            "Unsupported file. Use images, videos, audio, PDF, or common documents."
        )
    size = uploaded_file.size or 0
    cap = _max_bytes(kind)
    if size > cap:
        raise ValueError(
            f'"{uploaded_file.name}" is too large. Max {_mb(cap)} MB for {kind}.'
        )
    return kind