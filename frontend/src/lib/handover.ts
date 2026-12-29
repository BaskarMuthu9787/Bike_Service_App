import type { Booking, FuelLevel, HandoverLeg, HandoverRecord } from "../types";

export const MIN_HANDOVER_PHOTOS = 2;

export const FUEL_LEVELS: { value: FuelLevel; label: string }[] = [
  { value: "empty", label: "Empty / reserve" },
  { value: "quarter", label: "1/4" },
  { value: "half", label: "1/2" },
  { value: "three_quarter", label: "3/4" },
  { value: "full", label: "Full" },
];

type HandoverBooking = Pick<
  Booking,
  "status" | "service_mode" | "requires_pickup" | "handovers"
>;

/** Which handover has to happen before the next status, if any. Mirrors backend handover.py. */
export function handoverLegDue(booking: HandoverBooking): HandoverLeg | null {
  const mode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  if (mode !== "pickup") return null;
  if (booking.status === "on_the_way") return "pickup";
  if (booking.status === "return_on_the_way") return "return";
  return null;
}

export function handoverRecord(
  booking: Pick<Booking, "handovers">,
  leg: HandoverLeg,
): HandoverRecord | undefined {
  return booking.handovers?.find((h) => h.leg === leg);
}

/** True while the runner still has to finish photos + OTP. */
export function handoverPending(booking: HandoverBooking): boolean {
  const leg = handoverLegDue(booking);
  return leg !== null && !handoverRecord(booking, leg)?.verified_at;
}

export function handoverFormError(input: {
  photos: number;
  odometer: string;
  fuel: string;
}): string | null {
  if (input.photos < MIN_HANDOVER_PHOTOS) {
    return `Add at least ${MIN_HANDOVER_PHOTOS} photos of the vehicle`;
  }
  if (!/^\d{1,7}$/.test(input.odometer.trim())) return "Enter the odometer reading in km";
  if (!input.fuel) return "Choose the fuel level";
  return null;
}
