import type { Booking } from "../types";

export function hasApprovedRepairs(booking: Booking): boolean {
  return (
    booking.repair_options?.some((o) => o.customer_decision === "approved") ?? false
  );
}

export function hasPendingRepairReview(booking: Booking): boolean {
  return (
    booking.status === "awaiting_repair_approval" &&
    (booking.repair_options?.some((o) => o.customer_decision === "pending") ?? false)
  );
}

export function mechanicNeedsRepairProposal(booking: Booking): boolean {
  if (booking.status !== "in_service") return false;
  return !hasApprovedRepairs(booking);
}