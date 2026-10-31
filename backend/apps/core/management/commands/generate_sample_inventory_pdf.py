"""Generate a valid sample shop inventory PDF for portal testing."""

from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle


class Command(BaseCommand):
    help = "Create backend/fixtures/samples/shop-inventory-sample.pdf (valid test file for shop upload)"

    def handle(self, *args, **options):
        out = Path(settings.BASE_DIR) / "fixtures" / "samples" / "shop-inventory-sample.pdf"
        out.parent.mkdir(parents=True, exist_ok=True)

        doc = SimpleDocTemplate(
            str(out),
            pagesize=A4,
            rightMargin=36,
            leftMargin=36,
            topMargin=48,
            bottomMargin=36,
        )
        styles = getSampleStyleSheet()
        story = [
            Paragraph("Shop SKU Price List — Sample", styles["Title"]),
            Spacer(1, 12),
            Paragraph(
                "Use this file to test PDF import on the shop owner Stock tab.",
                styles["Normal"],
            ),
            Spacer(1, 16),
        ]
        data = [
            ["sku", "name", "price", "quantity", "unit", "brand"],
            ["BRK-PAD-001", "Front brake pads", "450", "25", "piece", "Bosch"],
            ["OIL-10W40-1L", "Engine oil 10W40", "320", "40", "1L", "Castrol"],
            ["CHAIN-428", "Drive chain 428", "890", "12", "piece", "RK"],
            ["SPARK-NGK", "Spark plug NGK", "180", "30", "piece", "NGK"],
            ["FILTER-AIR", "Air filter element", "220", "18", "piece", "Mann"],
        ]
        table = Table(data, repeatRows=1)
        table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1a4d2e")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 9),
                    ("GRID", (0, 0), (-1, -1), 0.5, colors.grey),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f5f5f0")]),
                    ("ALIGN", (2, 1), (3, -1), "RIGHT"),
                ]
            )
        )
        story.append(table)
        doc.build(story)
        self.stdout.write(self.style.SUCCESS(f"Wrote {out} ({out.stat().st_size} bytes)"))
