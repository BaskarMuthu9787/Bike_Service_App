# MinIO for Chennai BikeCare uploads

## Same MinIO as datalakehouse-mini? **Yes — recommended**

One MinIO server on your machine is enough:

| Port | Purpose |
|------|---------|
| **9000** | S3 API (Django connects here) |
| **9001** | Web console (browse buckets) |

Use a **dedicated bucket** for this app (e.g. `bike-service-media`). Do **not** store bike uploads inside datalake buckets like `demo` or `spatialdate`.

Objects are stored under:

```text
bike-service-media/
  booking_media/
    <booking_id>/
      photo.jpg
```

## `.env` (project root or `backend/.env`)

```env
USE_S3=true
AWS_ACCESS_KEY_ID=<your-minio-root-user>
AWS_SECRET_ACCESS_KEY=<your-minio-root-password>
AWS_STORAGE_BUCKET_NAME=bike-service-media
AWS_S3_ENDPOINT_URL=http://localhost:9000
AWS_S3_REGION_NAME=ap-south-1
```

- **Django on Windows (`runserver`)**: `http://localhost:9000`
- **Django inside Docker**: `http://host.docker.internal:9000` (Mac/Win) or host IP — **not** `localhost` from inside the container

Credentials must match your **datalakehouse** MinIO `MINIO_ROOT_USER` / `MINIO_ROOT_PASSWORD`.

## One-time bucket setup

With MinIO running (e.g. `minio-1` container):

```powershell
cd c:\Bike_Service_APP\backend
$env:USE_S3="true"
# Load other vars from your .env or set AWS_* as above
python manage.py ensure_minio_bucket
```

Or create **bike-service-media** manually in the console at http://localhost:9001.

## Restart API

After changing `USE_S3`, restart Django so `STORAGES` uses S3.

## Verify

1. Book a service with a small image.
2. In MinIO console → `bike-service-media` → `booking_media/<id>/`.
3. Open **Booking detail** in the app → attachments with **View** / **Download**.

## Fallback

`USE_S3=false` → files in `backend/media/` (no MinIO required).