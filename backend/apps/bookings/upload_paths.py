from django.utils.text import get_valid_filename


def booking_media_upload_to(instance, filename: str) -> str:
    """Store under booking_media/<booking_id>/ for tidy MinIO folders."""
    safe = get_valid_filename(filename)
    booking_id = getattr(instance, "booking_id", None) or "pending"
    return f"booking_media/{booking_id}/{safe}"