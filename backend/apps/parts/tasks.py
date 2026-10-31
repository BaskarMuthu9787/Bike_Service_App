import logging

from celery import shared_task

logger = logging.getLogger(__name__)


@shared_task
def extract_inventory_import_task(import_id: int):
    from .inventory_extraction import run_extraction_for_import

    run_extraction_for_import(import_id)
