import type { Booking, ServiceVertical } from "../types";
import { verticalPaths } from "./verticalPaths";

export function canRebookBooking(status: string): boolean {
  return status === "rejected" || status === "timed_out";
}

export function rebookPath(booking: Pick<Booking, "id" | "vertical">): string {
  const vertical: ServiceVertical = booking.vertical === "car" ? "car" : "bike";
  return `${verticalPaths.newBooking(vertical)}?from_booking=${booking.id}`;
}
