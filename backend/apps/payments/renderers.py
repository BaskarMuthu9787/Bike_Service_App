from rest_framework.renderers import BaseRenderer


class PDFPassthroughRenderer(BaseRenderer):
    """Allow clients to request application/pdf without 406 on file download views."""

    media_type = "application/pdf"
    format = "pdf"
    charset = None

    def render(self, data, accepted_media_type=None, renderer_context=None):
        if isinstance(data, (bytes, bytearray)):
            return bytes(data)
        return data
