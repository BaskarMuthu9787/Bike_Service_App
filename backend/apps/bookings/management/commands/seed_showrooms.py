"""Car showrooms around Chennai. Places: (c) OpenStreetMap contributors (ODbL), January 2027,
and public dealer listings. Safe to run again: it updates the same rows."""

import csv
from pathlib import Path

from django.core.management.base import BaseCommand

from apps.bookings.models import CarShowroom

FILE = Path(__file__).resolve().parents[2] / "data" / "car_showrooms.csv"


class Command(BaseCommand):
    help = "Load the showrooms shown on the map of a car job"

    def handle(self, *args, **options):
        with FILE.open(encoding="utf-8", newline="") as file:
            rows = list(csv.DictReader(file))
        for row in rows:
            CarShowroom.objects.update_or_create(
                ref=row["ref"],
                defaults={
                    "name": row["name"],
                    "brand": row["brand"],
                    "latitude": row["lat"],
                    "longitude": row["lng"],
                    "phone": row["phone"] or "",
                    "address": row["address"] or "",
                    "approximate": bool(row["approximate"]),
                },
            )
        self.stdout.write(self.style.SUCCESS(f"{len(rows)} showrooms ready"))
