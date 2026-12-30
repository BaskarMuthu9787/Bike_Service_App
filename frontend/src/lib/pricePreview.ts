import type { BookingPricePreview } from "../types";

export function formatRupees(value: string | number | null | undefined): string {
  const amount = Number(value ?? 0);
  if (!Number.isFinite(amount)) return "₹0.00";
  return `₹${amount.toFixed(2)}`;
}

export function pickupFeeNote(preview: BookingPricePreview | undefined): string {
  if (!preview) return "";
  if (preview.service_mode !== "pickup") {
    return "Workshop visit has no pickup fee.";
  }
  if (preview.fee_estimated) {
    return "Road route was unavailable, so the pickup fee uses straight-line km and is estimated.";
  }
  const minimum = Number(preview.min_trip_fee);
  return `Pickup fee is ₹${preview.rate_per_km} per road km${minimum > 0 ? `, at least ₹${minimum}` : ""}.`;
}
