"""Booking issue media limits — keep aligned with frontend/src/lib/bookingMediaLimits.ts"""

from __future__ import annotations

import mimetypes

from apps.core.file_kinds import media_kind_from_name

MAX_FILES = 8
MAX_TOTAL_BYTES = 50 * 1024 * 1024
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_VIDEO_BYTES = 25 * 1024 * 1024
MAX_PDF_BYTES = 10 * 1024 * 1024

ALLOWED_IMAGE_PREFIX = "image/"
ALLOWED_VIDEO_PREFIX = "video/"
ALLOWED_PDF_TYPES = frozenset({"application/pdf"})


def _classify(uploaded_file) -> str | None:
    content_type = (uploaded_file.content_type or "").lower()
    name = (uploaded_file.name or "").lower()
    if content_type.startswith(ALLOWED_IMAGE_PREFIX):
        return "image"
    if content_type.startswith(ALLOWED_VIDEO_PREFIX):
        return "video"
    if content_type in ALLOWED_PDF_TYPES or name.endswith(".pdf"):
        return "pdf"
    by_name = media_kind_from_name(name)
    if by_name:
        return by_name
    guessed, _ = mimetypes.guess_type(name)
    if guessed:
        if guessed.startswith(ALLOWED_IMAGE_PREFIX):
            return "image"
        if guessed.startswith(ALLOWED_VIDEO_PREFIX):
            return "video"
        if guessed == "application/pdf":
            return "pdf"
    return None


def _max_bytes(kind: str) -> int:
    if kind == "video":
        return MAX_VIDEO_BYTES
    if kind == "pdf":
        return MAX_PDF_BYTES
    return MAX_IMAGE_BYTES


def _mb(n: int) -> int:
    return n // (1024 * 1024)


def validate_booking_media_files(files) -> None:
    """Raise ValueError with a user-facing message when validation fails."""
    if not files:
        return
    if len(files) > MAX_FILES:
        raise ValueError(f"You can attach at most {MAX_FILES} files per booking.")

    total = 0
    for f in files:
        kind = _classify(f)
        if not kind:
            raise ValueError(
                "Unsupported file type. Use images, videos, or PDF only."
            )
        size = f.size or 0
        cap = _max_bytes(kind)
        if size > cap:
            raise ValueError(
                f'"{f.name}" is too large ({_mb(size)} MB). '
                f"Max per file: {_mb(cap)} MB for {kind}."
            )
        total += size

    if total > MAX_TOTAL_BYTES:
        raise ValueError(
            f"Total attachment size is {_mb(total)} MB. "
            f"Maximum allowed together is {_mb(MAX_TOTAL_BYTES)} MB."
        )