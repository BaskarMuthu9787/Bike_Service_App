"""Photos people take with a phone: checked, made smaller, and without the place they were taken."""

import io
import uuid

from django.core.files.base import ContentFile
from django.http import FileResponse, Http404
from PIL import Image, ImageOps

MAX_BYTES = 10 * 1024 * 1024
MAX_SIDE = 1600


def clean_photo(upload) -> ContentFile:
    """A new JPEG. Saving it again drops GPS data and anything hidden in the file."""
    if not upload:
        raise ValueError("Choose a photo")
    if upload.size > MAX_BYTES:
        raise ValueError("This photo is larger than 10 MB. Choose a smaller one.")
    try:
        picture = Image.open(upload)
        if picture.format not in ("JPEG", "PNG", "WEBP"):
            raise ValueError("wrong format")
        picture = ImageOps.exif_transpose(picture).convert("RGB")
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError) as exc:
        raise ValueError("Use a JPG, PNG or WEBP photo") from exc
    picture.thumbnail((MAX_SIDE, MAX_SIDE))
    out = io.BytesIO()
    picture.save(out, "JPEG", quality=85)
    return ContentFile(out.getvalue(), name=f"{uuid.uuid4().hex}.jpg")


def photo_response(photo) -> FileResponse:
    if not photo:
        raise Http404
    try:
        return FileResponse(photo.open("rb"), content_type="image/jpeg")
    except FileNotFoundError as exc:
        raise Http404 from exc
