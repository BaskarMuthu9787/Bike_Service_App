"""PDF invoice and payment history reports (ReportLab).

Layout follows common Indian GST tax-invoice / Razorpay-style receipt patterns:
company block, bill-to, line table, tax summary, payment reference footer.
"""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from io import BytesIO
from typing import Iterable

from django.conf import settings
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from apps.payments.models import Payment

# Demo merchant details (pilot — replace in production)
MERCHANT = {
    "name": "Chennai BikeCare Services",
    "tagline": "Doorstep two-wheeler service · Chennai & suburbs",
    "address": "42, Lattice Bridge Road, Adyar, Chennai 600020",
    "gstin": "33AABCU9603R1ZM",
    "pan": "AABCU9603R",
    "email": "billing@bikeservice.chennai",
    "phone": "+91 44 4000 2211",
    "website": "www.bikeservice.chennai",
}


def _inr(amount) -> str:
    return f"₹{Decimal(amount):,.2f}"


def _styles():
    base = getSampleStyleSheet()
    return {
        "title": ParagraphStyle(
            "title",
            parent=base["Heading1"],
            fontSize=16,
            textColor=colors.HexColor("#1B4332"),
            spaceAfter=4,
        ),
        "muted": ParagraphStyle(
            "muted",
            parent=base["Normal"],
            fontSize=8,
            textColor=colors.grey,
        ),
        "normal": ParagraphStyle("normal", parent=base["Normal"], fontSize=9),
        "bold": ParagraphStyle("bold", parent=base["Normal"], fontSize=9, fontName="Helvetica-Bold"),
    }


def _header_block(title: str, subtitle: str | None = None) -> list:
    st = _styles()
    flow = [
        Paragraph(MERCHANT["name"], st["title"]),
        Paragraph(MERCHANT["tagline"], st["muted"]),
        Spacer(1, 4),
        Paragraph(
            f"{MERCHANT['address']}<br/>GSTIN: {MERCHANT['gstin']} · PAN: {MERCHANT['pan']}<br/>"
            f"{MERCHANT['email']} · {MERCHANT['phone']}",
            st["muted"],
        ),
        Spacer(1, 10),
        Paragraph(f"<b>{title}</b>", st["bold"]),
    ]
    if subtitle:
        flow.append(Paragraph(subtitle, st["muted"]))
    flow.append(Spacer(1, 8))
    return flow


def build_invoice_pdf(payment: Payment) -> bytes:
    booking = payment.booking
    customer = booking.customer
    buffer = BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=A4,
        leftMargin=18 * mm,
        rightMargin=18 * mm,
        topMargin=16 * mm,
        bottomMargin=16 * mm,
    )
    st = _styles()
    paid_at = timezone.localtime(payment.updated_at)
    inv_no = payment.invoice_number or f"INV-{payment.id}"

    flow = _header_block(
        "TAX INVOICE",
        f"Invoice No. {inv_no} · Date: {paid_at.strftime('%d-%b-%Y')}",
    )

    bill_data = [
        ["Bill To", "Service Details"],
        [
            f"{customer.full_name}\n{customer.phone or '—'}\n{customer.email}",
            f"Booking: {booking.booking_number}\n"
            f"Service: {booking.get_service_type_display()}\n"
            f"Bike: {booking.bike}\n"
            f"Location: {booking.address_line}, {booking.city} {booking.pincode}".strip(),
        ],
    ]
    bill_table = Table(bill_data, colWidths=[85 * mm, 85 * mm])
    bill_table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#E8F5E9")),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.grey),
                ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                ("LEFTPADDING", (0, 0), (-1, -1), 6),
                ("RIGHTPADDING", (0, 0), (-1, -1), 6),
                ("TOPPADDING", (0, 0), (-1, -1), 6),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    flow.append(bill_table)
    flow.append(Spacer(1, 12))

    gst_pct = getattr(settings, "GST_PERCENT", 18)
    labour = booking.labour_amount or Decimal("0")
    parts = booking.parts_amount or Decimal("0")
    platform = booking.platform_fee or Decimal("0")
    discount = booking.discount_amount or Decimal("0")
    gst = booking.gst_amount or Decimal("0")
    if booking.total_amount and booking.total_amount > 0:
        total = booking.total_amount
    else:
        sub = labour + parts + platform - discount
        gst = gst or (sub * Decimal(gst_pct) / Decimal("100")).quantize(Decimal("0.01"))
        total = sub + gst

    rows = [
        ["#", "Description", "HSN/SAC", "Qty", "Rate (₹)", "Amount (₹)"],
        ["1", f"Labour — {booking.get_service_type_display()}", "998714", "1", f"{labour:.2f}", f"{labour:.2f}"],
        ["2", "Parts & consumables", "8714", "1", f"{parts:.2f}", f"{parts:.2f}"],
    ]
    if platform > 0:
        rows.append(["3", "Platform service fee", "998599", "1", f"{platform:.2f}", f"{platform:.2f}"])
    if discount > 0:
        rows.append(["", "Discount", "", "", "", f"-{discount:.2f}"])

    items = Table(rows, colWidths=[12 * mm, 62 * mm, 22 * mm, 14 * mm, 28 * mm, 28 * mm])
    items.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1B4332")),
                ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                ("FONTSIZE", (0, 0), (-1, -1), 8),
                ("ALIGN", (3, 1), (-1, -1), "RIGHT"),
                ("BOX", (0, 0), (-1, -1), 0.5, colors.grey),
                ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#FAFAFA")]),
            ]
        )
    )
    flow.append(items)
    flow.append(Spacer(1, 10))

    summary = [
        ["", "", "", "", "Subtotal", _inr(labour + parts + platform - discount)],
        ["", "", "", "", f"GST ({gst_pct}%)", _inr(gst)],
        ["", "", "", "", "Invoice total", _inr(total)],
        ["", "", "", "", f"Paid ({payment.get_purpose_display()})", _inr(payment.amount)],
    ]
    sum_table = Table(summary, colWidths=[12 * mm, 62 * mm, 22 * mm, 14 * mm, 28 * mm, 28 * mm])
    sum_table.setStyle(
        TableStyle(
            [
                ("FONTSIZE", (0, 0), (-1, -1), 9),
                ("ALIGN", (4, 0), (-1, -1), "RIGHT"),
                ("FONTNAME", (4, -2), (-1, -1), "Helvetica-Bold"),
                ("LINEABOVE", (4, -2), (-1, -2), 1, colors.grey),
            ]
        )
    )
    flow.append(sum_table)
    flow.append(Spacer(1, 14))

    flow.append(
        Paragraph(
            "<b>Payment reference</b><br/>"
            f"Razorpay Order: {payment.razorpay_order_id or '—'}<br/>"
            f"Razorpay Payment: {payment.razorpay_payment_id or '—'}<br/>"
            f"Status: {payment.get_status_display()} · Mode: UPI / Card (via Razorpay)",
            st["normal"],
        )
    )
    flow.append(Spacer(1, 12))
    flow.append(
        Paragraph(
            "This is a computer-generated invoice. Service covered under SAC 998714 (maintenance & repair). "
            "For support, email billing@bikeservice.chennai with your booking number.",
            st["muted"],
        )
    )

    doc.build(flow)
    buffer.seek(0)
    return buffer.read()


def build_payment_history_report(
    *,
    customer_name: str,
    customer_email: str,
    payments: Iterable[Payment],
    generated_at: datetime | None = None,
) -> bytes:
    generated_at = generated_at or timezone.localtime()
    payment_list = list(payments)
    buffer = BytesIO()
    doc = SimpleDocTemplate(buffer, pagesize=A4, leftMargin=16 * mm, rightMargin=16 * mm, topMargin=14 * mm)
    st = _styles()

    flow = _header_block(
        "PAYMENT HISTORY REPORT",
        f"Generated {generated_at.strftime('%d-%b-%Y %H:%M %Z')} · Account: {customer_email}",
    )
    flow.append(Paragraph(f"Customer: <b>{customer_name}</b>", st["normal"]))
    flow.append(Spacer(1, 10))

    if not payment_list:
        flow.append(Paragraph("No captured payments on record.", st["normal"]))
    else:
        total_paid = sum(p.amount for p in payment_list)
        rows = [["Date", "Invoice", "Booking", "Purpose", "Status", "Amount (₹)"]]
        for p in payment_list:
            b = p.booking
            rows.append(
                [
                    timezone.localtime(p.updated_at).strftime("%d-%b-%Y"),
                    p.invoice_number or f"#{p.id}",
                    b.booking_number if b else "—",
                    p.get_purpose_display(),
                    p.get_status_display(),
                    f"{p.amount:.2f}",
                ]
            )
        rows.append(["", "", "", "", "Total paid", f"{total_paid:.2f}"])

        table = Table(rows, colWidths=[24 * mm, 32 * mm, 32 * mm, 22 * mm, 24 * mm, 26 * mm])
        table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#1B4332")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.whitesmoke),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, -1), 8),
                    ("ALIGN", (-1, 0), (-1, -1), "RIGHT"),
                    ("BOX", (0, 0), (-1, -1), 0.5, colors.grey),
                    ("INNERGRID", (0, 0), (-1, -1), 0.25, colors.lightgrey),
                    ("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                    ("BACKGROUND", (0, -1), (-1, -1), colors.HexColor("#E8F5E9")),
                ]
            )
        )
        flow.append(table)
        flow.append(Spacer(1, 12))
        flow.append(
            Paragraph(
                f"Summary: {len(payment_list)} transaction(s) · Total {_inr(total_paid)}. "
                "Individual tax invoices are available from the Payments page.",
                st["muted"],
            )
        )

    doc.build(flow)
    buffer.seek(0)
    return buffer.read()
