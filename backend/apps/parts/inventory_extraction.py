"""Run PDF/image extraction for a ShopInventoryImport job."""

import logging

from .inventory_document_extract import extract_inventory_rows, is_document_source
from .inventory_import import rows_to_json_storage
from .models import ShopInventoryImport

logger = logging.getLogger(__name__)


def run_extraction_for_import(import_id: int) -> ShopInventoryImport:
    job = ShopInventoryImport.objects.select_related("shop").get(pk=import_id)
    if not is_document_source(job.source_type):
        raise ValueError(f"Import {import_id} is not a document source")

    job.status = ShopInventoryImport.Status.PROCESSING
    job.save(update_fields=["status", "updated_at"])

    try:
        with job.source_file.open("rb") as fh:
            data = fh.read()
        rows, meta = extract_inventory_rows(job.original_filename, data)
        job.preview_rows = rows_to_json_storage(rows)
        for i, stored in enumerate(job.preview_rows):
            if i < len(rows) and rows[i].get("confidence") is not None:
                stored["confidence"] = rows[i]["confidence"]
        job.rows_total = len(job.preview_rows)
        job.extraction_metadata = meta
        job.status = ShopInventoryImport.Status.PENDING_REVIEW
        job.error_details = []
        job.save(
            update_fields=[
                "preview_rows",
                "rows_total",
                "extraction_metadata",
                "status",
                "error_details",
                "updated_at",
            ]
        )
        return job
    except Exception as exc:
        logger.exception("Extraction error import=%s", import_id)
        job.status = ShopInventoryImport.Status.FAILED
        job.error_details = [{"error": str(exc)}]
        job.extraction_metadata = {"error": str(exc)}
        job.save(
            update_fields=["status", "error_details", "extraction_metadata", "updated_at"]
        )
        return job


def queue_inventory_extraction(import_id: int) -> None:
    """Enqueue Celery task or run synchronously when broker is unavailable."""
    from django.conf import settings

    if getattr(settings, "CELERY_TASK_ALWAYS_EAGER", False):
        run_extraction_for_import(import_id)
        return

    try:
        from .tasks import extract_inventory_import_task

        extract_inventory_import_task.delay(import_id)
    except Exception:
        logger.warning("Celery unavailable — running inventory extraction synchronously")
        run_extraction_for_import(import_id)
