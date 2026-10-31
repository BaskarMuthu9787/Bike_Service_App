"""UPI deep-link helpers (NPCI-style upi://pay URI)."""

from __future__ import annotations

from decimal import Decimal
from urllib.parse import quote


def build_upi_pay_uri(
    *,
    vpa: str,
    payee_name: str,
    amount: Decimal,
    transaction_note: str,
) -> str:
    vpa = (vpa or "").strip()
    if not vpa:
        raise ValueError("UPI ID is required")
    am = f"{Decimal(amount).quantize(Decimal('0.01')):.2f}"
    pn = quote((payee_name or "Payee")[:80])
    tn = quote((transaction_note or "Payment")[:80])
    return f"upi://pay?pa={quote(vpa)}&pn={pn}&am={am}&cu=INR&tn={tn}"
