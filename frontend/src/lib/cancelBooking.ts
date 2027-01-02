import type { Booking, BookingStatus, CancelQuote } from "../types";

const AFTER_ACCEPT_CANCEL: BookingStatus[] = [
  "accepted",
  "on_the_way",
  "vehicle_picked_up",
  "on_the_way_to_workshop",
  "in_service",
  "awaiting_repair_approval",
  "repair_finished",
  "waiting_approval",
];

export function canCustomerCancelBooking(status: BookingStatus | undefined): boolean {
  if (!status) return false;
  return status === "requested" || AFTER_ACCEPT_CANCEL.includes(status);
}

export function canMechanicCancelBooking(status: BookingStatus | undefined): boolean {
  if (!status) return false;
  return AFTER_ACCEPT_CANCEL.includes(status);
}

export function cancelNeedsReturn(
  status: BookingStatus | undefined,
  serviceMode: string | undefined,
): boolean {
  if (!status) return false;
  if (serviceMode === "pickup") {
    return [
      "vehicle_picked_up",
      "on_the_way_to_workshop",
      "in_service",
      "awaiting_repair_approval",
      "repair_finished",
      "waiting_approval",
    ].includes(status);
  }
  return ["in_service", "awaiting_repair_approval", "repair_finished", "waiting_approval"].includes(
    status,
  );
}

export function cancelCostSummary(quote: CancelQuote): string {
  return Number(quote.total) > 0
    ? `Cancelling now costs ₹${quote.total}`
    : "Cancelling now is free";
}

export function cancelCostLines(quote: CancelQuote): string[] {
  const lines: string[] = [];
  if (Number(quote.other_charges) > 0 && !quote.lines?.length) {
    lines.push(
      `Cancellation fee ₹${quote.cancellation_fee} + trips and approved work ₹${quote.other_charges} (tax included).`,
    );
  }
  if (Number(quote.advance_paid) > 0) {
    lines.push(
      Number(quote.refund) > 0
        ? `₹${quote.refund} of your ₹${quote.advance_paid} advance will be refunded.`
        : `Your ₹${quote.advance_paid} advance is used first. You still pay ₹${quote.amount_due}.`,
    );
  }
  return lines;
}

/** A cancelled booking whose charge is still unpaid. A car has no fee, only parts, work and trips. */
export function owesCancellationCharge(booking: Booking): boolean {
  return (
    booking.status === "cancelled" &&
    (Number(booking.cancellation_fee) > 0 || booking.vertical === "car") &&
    Number(booking.amount_due) > 0
  );
}

const ADVANCE_STATUSES: BookingStatus[] = [
  "requested",
  "accepted",
  "on_the_way",
  "vehicle_picked_up",
  "on_the_way_to_workshop",
  "in_service",
];

/** For a car the advance is the customer's own choice. */
export function advanceLabel(booking: Pick<Booking, "vertical">): string {
  const amount = Number(import.meta.env.VITE_CAR_ADVANCE_AMOUNT) || 1000;
  return booking.vertical === "car" ? `advance ₹${amount.toLocaleString("en-IN")} (only if you want)` : "advance";
}

/** One advance, any time before the final bill. */
export function canPayAdvance(booking: Booking, status: BookingStatus): boolean {
  return (
    ADVANCE_STATUSES.includes(status) &&
    Boolean(booking.mechanic_detail) &&
    Number(booking.advance_paid) <= 0 &&
    !booking.cancellation_return_pending
  );
}
