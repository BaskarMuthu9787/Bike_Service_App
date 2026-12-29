import type { BookingStatus } from "../types";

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
