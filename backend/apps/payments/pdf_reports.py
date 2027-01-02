"""PDF bill and payment history (ReportLab)."""

from __future__ import annotations

from datetime import datetime
from decimal import Decimal
from io import BytesIO
from pathlib import Path
from typing import Iterable
from xml.sax.saxutils import escape

from django.conf import settings
from django.utils import timezone
from reportlab.lib import colors
from reportlab.lib.enums import TA_RIGHT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import KeepTogether, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from apps.payments.models import Payment

# The fonts built into PDF have no rupee sign, so the app's own font is embedded.
FONT, BOLD = "AnekLatin", "AnekLatin-Bold"
_FONTS = Path(__file__).resolve().parent / "fonts"
pdfmetrics.registerFont(TTFont(FONT, _FONTS / "AnekLatin-Regular.ttf"))
pdfmetrics.registerFont(TTFont(BOLD, _FONTS / "AnekLatin-Bold.ttf"))
pdfmetrics.registerFontFamily(FONT, normal=FONT, bold=BOLD, italic=FONT, boldItalic=BOLD)

GREEN = colors.HexColor("#0B5D3B")
TINT = colors.HexColor("#E6F2EA")
YELLOW = colors.HexColor("#FFC61A")
INK = colors.HexColor("#16241D")
GREY = colors.HexColor("#5B6B62")
LINE = colors.HexColor("#CBD8D0")

WIDTH = 174 * mm  # A4 less the side margins
ZERO = Decimal("0.00")
SERVICE_CODE = "998714"  # SAC: repair of vehicles


def _inr(amount) -> str:
    """₹1,23,456.00: lakhs and crores, as written in India."""
    amount = Decimal(amount or 0).quantize(Decimal("0.01"))
    whole, paise = f"{abs(amount):.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    while head:
        tail = f"{head[-2:]},{tail}"
        head = head[:-2]
    return f"{'-' if amount < 0 else ''}₹{tail}.{paise}"


_ONES = (
    "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
    "fifteen sixteen seventeen eighteen nineteen"
).split()
_TENS = "- - twenty thirty forty fifty sixty seventy eighty ninety".split()


def _words(n: int) -> str:
    if n < 20:
        return _ONES[n]
    if n < 100:
        return _TENS[n // 10] + (f" {_ONES[n % 10]}" if n % 10 else "")
    for size, name in ((10_000_000, "crore"), (100_000, "lakh"), (1_000, "thousand"), (100, "hundred")):
        if n >= size:
            rest = n % size
            joint = " and " if size == 100 else " "
            return f"{_words(n // size)} {name}" + (f"{joint}{_words(rest)}" if rest else "")
    return ""


def amount_in_words(amount) -> str:
    amount = Decimal(amount or 0).quantize(Decimal("0.01"))
    rupees, paise = int(amount), int(amount * 100) % 100
    text = f"{_words(rupees)} rupees"
    if paise:
        text += f" and {_words(paise)} paise"
    return f"{text[0].upper()}{text[1:]} only"


def _style(name, **kw) -> ParagraphStyle:
    return ParagraphStyle(name, **{"fontName": FONT, "fontSize": 9, "leading": 12.5, "textColor": INK, **kw})


STYLES = {
    "brand": _style("brand", fontName=BOLD, fontSize=19, leading=23, textColor=GREEN),
    "title": _style("title", fontName=BOLD, fontSize=14, leading=18, alignment=TA_RIGHT),
    "normal": _style("normal"),
    "right": _style("right", alignment=TA_RIGHT),
    "muted": _style("muted", fontSize=8, leading=11, textColor=GREY),
    "muted_right": _style("muted_right", fontSize=8, leading=11, textColor=GREY, alignment=TA_RIGHT),
    "head": _style("head", fontName=BOLD, textColor=GREEN),
    "th": _style("th", fontName=BOLD, fontSize=8.5, textColor=colors.white),
    "th_right": _style("th_right", fontName=BOLD, fontSize=8.5, textColor=colors.white, alignment=TA_RIGHT),
    "total": _style("total", fontName=BOLD, fontSize=12, leading=15),
    "total_right": _style("total_right", fontName=BOLD, fontSize=12, leading=15, alignment=TA_RIGHT),
}


def _p(text, style="normal") -> Paragraph:
    """Names and addresses are typed by people, so & and < must not be read as markup."""
    return Paragraph(escape(str(text)), STYLES[style])


def _lines(rows: list[str], style="normal") -> Paragraph:
    return Paragraph("<br/>".join(escape(str(r)) for r in rows if r), STYLES[style])


def _facts(rows: list[tuple[str, object]]) -> Paragraph:
    return Paragraph(
        "<br/>".join(
            f'<font color="#5B6B62">{escape(label)}:</font> {escape(str(value))}' for label, value in rows if value
        ),
        STYLES["normal"],
    )


def _date(moment) -> str:
    return timezone.localtime(moment).strftime("%d %b %Y, %I:%M %p") if moment else ""


def _header(title: str, details: list[str]) -> list:
    company = settings.BUSINESS
    contact = [company["address"], ", ".join(filter(None, [company["phone"], company["email"]]))]
    if company["gstin"]:
        contact.append(f"GSTIN {company['gstin']}" + (f", PAN {company['pan']}" if company["pan"] else ""))
    table = Table(
        [
            [
                [_p(company["name"], "brand"), _lines([company["tagline"], *contact], "muted")],
                [_p(title, "title"), _lines(details, "muted_right")],
            ]
        ],
        colWidths=[104 * mm, 70 * mm],
    )
    table.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 8),
                ("LINEBELOW", (0, 0), (-1, -1), 2.5, YELLOW),
            ]
        )
    )
    return [table, Spacer(1, 10)]


def _boxes(left: tuple[str, object], right: tuple[str, object]) -> Table:
    table = Table(
        [[_p(left[0], "head"), _p(right[0], "head")], [left[1], right[1]]], colWidths=[WIDTH / 2, WIDTH / 2]
    )
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), TINT),
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BOX", (0, 0), (-1, -1), 0.6, LINE),
                ("LINEAFTER", (0, 0), (0, -1), 0.6, LINE),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 6),
            ]
        )
    )
    return table


def bill_sections(booking) -> list[tuple[str, list[dict]]]:
    """Every charge on the bill, grouped. Only work the customer approved reaches the bill items."""
    parts_code = "8708" if booking.car_id else "8714"  # HSN: car parts, two-wheeler parts

    def line(name, qty, rate, amount, code=""):
        return {"name": name, "qty": qty, "rate": Decimal(rate), "amount": Decimal(amount), "code": code}

    parts, labour, other = [], [], []
    for item in booking.estimate_items.filter(is_deleted=False).order_by("id"):
        if item.item_type == item.ItemType.PART:
            name = item.description.removeprefix("Parts — ")
            parts.append(line(name, item.quantity, item.unit_price, item.total_price, parts_code))
        elif item.item_type == item.ItemType.LABOUR:
            labour.append(line(item.description, item.quantity, item.unit_price, item.total_price, SERVICE_CODE))
        else:
            other.append(line(item.description, item.quantity, item.unit_price, item.total_price))

    # Old bookings can have the totals without the separate lines.
    if booking.parts_amount and not parts:
        parts.append(line("Parts used", 1, booking.parts_amount, booking.parts_amount, parts_code))
    if booking.labour_amount and not labour:
        name = booking.get_service_type_display()
        labour.append(line(name, 1, booking.labour_amount, booking.labour_amount, SERVICE_CODE))

    if booking.service_mode == booking.ServiceMode.PICKUP:
        for name, km, fee in (
            ("Pickup from your place", booking.pickup_distance_km, booking.pickup_fee),
            ("Return to your place", booking.drop_distance_km, booking.drop_fee),
        ):
            if fee:
                other.append(line(f"{name} ({km} km)" if km else name, 1, fee, fee))

    trips = booking.pickup_fee or booking.drop_fee
    other_title = "Pickup, return and other charges" if trips else "Other charges"
    sections = [("Parts changed", parts), ("Labour", labour), (other_title, other)]
    return [(title, lines) for title, lines in sections if lines]


def _items_table(sections) -> Table:
    rows = [
        [
            _p("#", "th"),
            _p("Description", "th"),
            _p("HSN/SAC", "th"),
            _p("Qty", "th_right"),
            _p("Price", "th_right"),
            _p("Amount", "th_right"),
        ]
    ]
    style = [
        ("BACKGROUND", (0, 0), (-1, 0), GREEN),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("BOX", (0, 0), (-1, -1), 0.6, LINE),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
    ]
    number = 0
    for title, lines in sections:
        at = len(rows)
        rows.append([_p(title, "head"), "", "", "", "", ""])
        style += [("SPAN", (0, at), (-1, at)), ("BACKGROUND", (0, at), (-1, at), TINT)]
        for item in lines:
            number += 1
            rows.append(
                [
                    _p(number),
                    _p(item["name"]),
                    _p(item["code"]),
                    _p(item["qty"], "right"),
                    _p(_inr(item["rate"]), "right"),
                    _p(_inr(item["amount"]), "right"),
                ]
            )
    table = Table(rows, colWidths=[10 * mm, 77 * mm, 21 * mm, 14 * mm, 25 * mm, 27 * mm], repeatRows=1)
    table.setStyle(TableStyle(style))
    return table


def _percent(value) -> str:
    return f"{Decimal(str(value)).normalize():f}%"


def bill_totals(booking, sections) -> list[tuple[str, Decimal]]:
    """The lines between the items and the total. They always add up to the total that was charged."""
    subtotal = sum((i["amount"] for _, lines in sections for i in lines), ZERO)
    gst = booking.gst_amount or ZERO
    rate = Decimal(str(settings.GST_PERCENT))
    rows = [("Subtotal", subtotal)]
    if gst and settings.BUSINESS["gstin"]:
        # A tax invoice inside Tamil Nadu shows the central and state halves.
        half = (gst / 2).quantize(Decimal("0.01"))
        rows += [(f"CGST ({_percent(rate / 2)})", half), (f"SGST ({_percent(rate / 2)})", gst - half)]
    else:
        rows.append((f"GST ({_percent(rate)})" if gst else "GST", gst))
    rows.append(("Platform fee", booking.platform_fee or ZERO))
    rows.append(("Discount", -(booking.discount_amount or ZERO)))
    rest = booking.total_amount - sum((amount for _, amount in rows), ZERO)
    if rest:
        rows.append(("Adjustment", rest))
    return rows


def _money_table(rows: list[tuple[str, object, str]]) -> Table:
    """Rows of (label, amount, kind); the kind "total" is the highlighted one."""
    table = Table(
        [
            [_p(label, "total" if kind else "normal"), _p(_inr(amount), "total_right" if kind else "right")]
            for label, amount, kind in rows
        ],
        colWidths=[44 * mm, 34 * mm],
    )
    style = [
        ("TOPPADDING", (0, 0), (-1, -1), 2.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3.5),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
    ]
    for at, (_, _, kind) in enumerate(rows):
        if kind:
            style += [("BACKGROUND", (0, at), (-1, at), YELLOW), ("BOTTOMPADDING", (0, at), (-1, at), 6)]
    table.setStyle(TableStyle(style))
    return table


_RECEIVED = (Payment.Status.CAPTURED, Payment.Status.REFUNDED, Payment.Status.PARTIALLY_REFUNDED)


def _method(payment: Payment) -> str:
    if payment.method == Payment.Method.RAZORPAY:
        return "Online"
    return f"UPI, {payment.get_method_display()}"


def _payments_table(payments: list[Payment]) -> Table:
    rows = [[_p("Paid on", "head"), _p("Paid by", "head"), _p("For", "head"), _p("Amount", "head")]]
    for p in payments:
        rows.append(
            [
                _p(_date(p.customer_reported_at or p.created_at)),
                _p(_method(p)),
                _p("Advance" if p.purpose == Payment.Purpose.ADVANCE else "Final bill"),
                _p(_inr(p.amount)),
            ]
        )
        if p.refund_amount:
            rows.append(["", "", _p("Refunded"), _p(_inr(-p.refund_amount))])
    table = Table(rows, colWidths=[52 * mm, 52 * mm, 38 * mm, 32 * mm])
    table.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, 0), TINT),
                ("BOX", (0, 0), (-1, -1), 0.6, LINE),
                ("LINEBELOW", (0, 0), (-1, -1), 0.4, LINE),
                ("TOPPADDING", (0, 0), (-1, -1), 4),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
            ]
        )
    )
    return table


def _customer_box(booking) -> Paragraph:
    customer = booking.customer
    # Map addresses sometimes already end with the city.
    city = "" if booking.city and booking.address_line.rstrip().endswith(booking.city) else booking.city
    place = " ".join(filter(None, [city, booking.pincode]))
    return _facts(
        [
            ("Name", customer.full_name),
            ("Phone", customer.phone),
            ("Email", customer.email),
            ("Address", ", ".join(filter(None, [booking.address_line, booking.landmark, place]))),
        ]
    )


def _mechanic_box(booking) -> Paragraph:
    """The mechanic's own phone and UPI ID stay private in the app, so they are not printed here."""
    mechanic = booking.mechanic
    if not mechanic:
        return _p("No mechanic was assigned")
    years = mechanic.experience_years
    return _facts(
        [
            ("Shop", mechanic.upi_display_name or f"{mechanic.user.full_name}'s workshop"),
            ("Mechanic", mechanic.user.full_name),
            ("Areas served", ", ".join(mechanic.service_areas or [])),
            ("Experience", f"{years} year{'' if years == 1 else 's'}" if years else ""),
        ]
    )


def _vehicle_box(booking) -> Paragraph:
    vehicle = booking.car or booking.bike
    rows = []
    if vehicle:
        name = " ".join(filter(None, [vehicle.brand, vehicle.model, getattr(vehicle, "variant", "")]))
        rows = [
            ("Car" if booking.car_id else "Bike", name),
            ("Number", vehicle.registration_number),
            ("Year", vehicle.year),
        ]
    return _facts(rows) if rows else _p("Not recorded")


def _document(title: str, author: str) -> tuple[BytesIO, SimpleDocTemplate]:
    buffer = BytesIO()
    return buffer, SimpleDocTemplate(
        buffer,
        pagesize=A4,
        # ReportLab adds 6 points inside the margin; take them off so text and tables line up.
        leftMargin=18 * mm - 6,
        rightMargin=18 * mm - 6,
        topMargin=15 * mm,
        bottomMargin=18 * mm,
        title=title,
        author=author,
    )


def _footer(canvas, doc):
    canvas.saveState()
    canvas.setFont(FONT, 8)
    canvas.setFillColor(GREY)
    canvas.drawString(18 * mm, 10 * mm, "Made by computer, so it needs no signature.")
    canvas.drawRightString(A4[0] - 18 * mm, 10 * mm, f"Page {doc.page}")
    canvas.restoreState()


def build_invoice_pdf(payment: Payment) -> bytes:
    """The full bill, or a small receipt when this payment was only the advance."""
    booking = payment.booking
    company = settings.BUSINESS
    number = payment.invoice_number or f"INV-{payment.id}"
    advance = payment.purpose == Payment.Purpose.ADVANCE
    # Some of the oldest payments belong to bookings that never got a bill.
    receipt = advance or not booking.total_amount
    if receipt:
        title = "Advance receipt" if advance else "Payment receipt"
    elif booking.cancellation_fee or booking.status == booking.Status.CANCELLED:
        title = "Cancellation bill"
    else:
        # Only a GST-registered business may call its bill a tax invoice.
        title = "Tax invoice" if company["gstin"] else "Service bill"

    buffer, doc = _document(f"{title} {number}", company["name"])
    flow = _header(
        title,
        [
            f"Bill no. {number}",
            f"Date {timezone.localtime(payment.customer_reported_at or payment.created_at).strftime('%d %b %Y')}",
            f"Booking {booking.booking_number}",
        ],
    )
    flow += [
        _boxes(("Customer", _customer_box(booking)), ("Shop and mechanic", _mechanic_box(booking))),
        Spacer(1, 7),
        _boxes(
            ("Vehicle", _vehicle_box(booking)),
            (
                "Service",
                _facts(
                    [
                        ("Service", booking.get_service_type_display()),
                        ("Type", booking.get_service_mode_display()),
                        ("Booked on", _date(booking.created_at)),
                        ("Work finished", _date(booking.completed_at)),
                    ]
                ),
            ),
        ),
        Spacer(1, 10),
    ]

    if receipt:
        table = _money_table([("Advance paid" if advance else "Paid", payment.amount, "total")])
        table.hAlign = "RIGHT"
        flow += [
            table,
            Spacer(1, 6),
            _p(f"In words: {amount_in_words(payment.amount)}", "muted_right"),
            Spacer(1, 12),
            _payments_table([payment]),
        ]
        if advance:
            note = "This advance is taken off the final bill. The final bill lists the parts, labour and GST."
            flow += [Spacer(1, 10), _p(note, "muted")]
    else:
        sections = bill_sections(booking)
        payments = list(Payment.active.filter(booking=booking, status__in=_RECEIVED).order_by("created_at"))
        paid = sum((p.amount - (p.refund_amount or ZERO) for p in payments), ZERO)
        rows = [(label, amount, "") for label, amount in bill_totals(booking, sections)]
        rows.append(("Total", booking.total_amount, "total"))
        rows.append(("Paid", paid, ""))
        rows.append(("Balance", max(booking.total_amount - paid, ZERO), ""))
        summary = Table(
            [
                [
                    [
                        _p("Total in words", "head"),
                        _p(amount_in_words(booking.total_amount)),
                    ],
                    _money_table(rows),
                ]
            ],
            colWidths=[WIDTH - 78 * mm, 78 * mm],
        )
        summary.setStyle(
            TableStyle(
                [
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("LEFTPADDING", (0, 0), (-1, -1), 0),
                    ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ]
            )
        )
        flow += [
            _items_table(sections),
            Spacer(1, 6),
            KeepTogether(
                [summary, Spacer(1, 10), _p("Payments received", "head"), Spacer(1, 3), _payments_table(payments)]
            ),
        ]

    contact = company["email"] or company["phone"]
    thanks = f"Thank you for choosing {company['name']}."
    if contact:
        thanks += f" For any question, contact {contact} with your booking number."
    flow += [Spacer(1, 12), _p(thanks, "muted")]
    doc.build(flow, onFirstPage=_footer, onLaterPages=_footer)
    return buffer.getvalue()


def build_payment_history_report(
    *,
    customer_name: str,
    customer_email: str,
    payments: Iterable[Payment],
    generated_at: datetime | None = None,
) -> bytes:
    generated_at = generated_at or timezone.now()
    payments = list(payments)
    buffer, doc = _document("Payment history", settings.BUSINESS["name"])
    flow = _header("Payment history", [customer_name, customer_email, f"Made on {_date(generated_at)}"])

    if not payments:
        flow.append(_p("No payments yet."))
    else:
        rows = [
            [
                _p("Date", "th"),
                _p("Booking and bill", "th"),
                _p("Vehicle", "th"),
                _p("Paid by", "th"),
                _p("For", "th"),
                _p("Amount", "th_right"),
            ]
        ]
        for p in payments:
            vehicle = p.booking.car or p.booking.bike
            rows.append(
                [
                    _p(timezone.localtime(p.customer_reported_at or p.created_at).strftime("%d %b %Y")),
                    [_p(p.booking.booking_number), _p(p.invoice_number or f"#{p.id}", "muted")],
                    _p(vehicle.registration_number if vehicle else "—"),
                    _p(_method(p)),
                    _p("Advance" if p.purpose == Payment.Purpose.ADVANCE else "Final bill"),
                    _p(_inr(p.amount), "right"),
                ]
            )
        rows.append(["", "", "", "", _p("Total", "total"), _p(_inr(sum(p.amount for p in payments)), "total_right")])
        table = Table(rows, colWidths=[23 * mm, 54 * mm, 25 * mm, 28 * mm, 19 * mm, 25 * mm], repeatRows=1)
        table.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), GREEN),
                    ("BACKGROUND", (0, -1), (-1, -1), YELLOW),
                    ("VALIGN", (0, 0), (-1, -1), "TOP"),
                    ("BOX", (0, 0), (-1, -1), 0.6, LINE),
                    ("LINEBELOW", (0, 0), (-1, -2), 0.4, LINE),
                    ("TOPPADDING", (0, 0), (-1, -1), 4),
                    ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ]
            )
        )
        flow += [table, Spacer(1, 10), _p("Each bill can be downloaded from the Payments page.", "muted")]

    doc.build(flow, onFirstPage=_footer, onLaterPages=_footer)
    return buffer.getvalue()
