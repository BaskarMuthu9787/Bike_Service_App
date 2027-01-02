"""Development file serving that never exposes private uploads by link."""

import posixpath

from django.conf import settings
from django.http import Http404
from django.views.static import serve

# These have signed-in download endpoints (or are for admins only).
PRIVATE_FOLDERS = ("booking_media", "chat", "mechanic_docs", "invoices", "shop_inventory_imports", "car_parts")


def public_media(request, path):
    clean = posixpath.normpath(path.replace("\\", "/")).lstrip("/")
    if clean.split("/", 1)[0].lower() in PRIVATE_FOLDERS:
        raise Http404
    return serve(request, clean, document_root=settings.MEDIA_ROOT)
