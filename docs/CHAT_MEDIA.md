# Booking chat — text & attachments (Phase 1 + 2)

Per-booking chat between **customer** and **assigned mechanic** (same access rules as before).

## Supported content

| Type | Phase | Max size | How |
|------|-------|----------|-----|
| Text | existing | — | Send field |
| Images | 1 | 10 MB | Attach |
| Video | 1 | 25 MB | Attach |
| PDF / documents | 1 | 10 MB | Attach (PDF, DOC/DOCX, XLS/XLSX, TXT) |
| Voice note | 2 | 5 MB, ≤ 3 min | Voice → Stop |

## API

- `GET /api/v1/chat/{booking_id}/` — history (last 200 messages)
- `POST /api/v1/chat/{booking_id}/` — `multipart/form-data`: optional `body`, optional `file`
- `GET /api/v1/chat/{booking_id}/messages/{message_id}/download/` — auth required (inline preview / download)

Files stored per booking: `chat/{booking_id}/{uuid}_{filename}.ext` in MinIO or `backend/media/` when `S3_FALLBACK_TO_LOCAL=true` and MinIO is down.

## Real-time

WebSocket `ws/chat/{booking_id}/` still supports **text-only** from socket; attachments are sent via HTTP POST, then broadcast to the room.

## Limits

Defined in `backend/apps/chat/media_limits.py` and `frontend/src/lib/chatMediaLimits.ts` — keep in sync.