"""Create the MinIO/S3 media bucket when USE_S3=true."""

import sys

import boto3
from botocore.exceptions import BotoCoreError, ClientError, EndpointConnectionError
from django.conf import settings
from django.core.management.base import BaseCommand

from apps.core.storage_utils import is_minio_reachable


class Command(BaseCommand):
    help = "Create AWS S3 / MinIO bucket for uploaded media (shop inventory files, etc.)"

    def handle(self, *args, **options):
        use_s3_requested = getattr(settings, "USE_S3_REQUESTED", False)
        if not use_s3_requested:
            self.stdout.write("USE_S3 is false — using local backend/media/. Nothing to do.")
            return

        endpoint = settings.AWS_S3_ENDPOINT_URL
        bucket = config_bucket_name()

        if not is_minio_reachable(endpoint):
            self.stderr.write(
                self.style.ERROR(
                    f"Cannot reach MinIO at {endpoint}.\n"
                    "  1. Start Docker Desktop, then run: .\\scripts\\setup-minio.ps1\n"
                    "  2. Or set USE_S3=false in .env (files go to backend/media/)\n"
                    "  3. Or keep USE_S3=true with S3_FALLBACK_TO_LOCAL=true (Django uses local media until MinIO is up)"
                )
            )
            raise SystemExit(1)

        self.stdout.write(f"Connecting to {endpoint} …")

        client = boto3.client(
            "s3",
            endpoint_url=endpoint,
            aws_access_key_id=settings.AWS_ACCESS_KEY_ID,
            aws_secret_access_key=settings.AWS_SECRET_ACCESS_KEY,
            region_name=getattr(settings, "AWS_S3_REGION_NAME", "ap-south-1"),
        )

        try:
            client.head_bucket(Bucket=bucket)
            self.stdout.write(self.style.SUCCESS(f"Bucket '{bucket}' already exists."))
            return
        except ClientError as exc:
            code = exc.response.get("Error", {}).get("Code", "")
            if code not in ("404", "NoSuchBucket", "403"):
                raise

        try:
            client.create_bucket(Bucket=bucket)
            self.stdout.write(self.style.SUCCESS(f"Created bucket '{bucket}'."))
        except (ClientError, EndpointConnectionError, BotoCoreError) as exc:
            self.stderr.write(self.style.ERROR(f"Could not create bucket '{bucket}': {exc}"))
            raise SystemExit(1) from exc


def config_bucket_name() -> str:
    from django.conf import settings

    return getattr(settings, "AWS_STORAGE_BUCKET_NAME", "bike-service-media")
