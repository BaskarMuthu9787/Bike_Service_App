import type { BookingLeg, BookingLegAssignment, BookingStatus } from "../types";

/** Colleague-facing labels only — not full booking lifecycle. */
export const COLLEAGUE_INBOUND_STEPS = [
  "Go to customer location",
  "Pick up vehicle at customer",
  "Bring vehicle to workshop",
  "Hand off at workshop",
] as const;

export const COLLEAGUE_RETURN_STEPS = [
  "Collect vehicle at workshop",
  "Go to customer location",
  "Hand vehicle to customer",
] as const;

export const COLLEAGUE_INBOUND_ACTIONS: Partial<Record<BookingStatus, { next: BookingStatus; label: string }>> = {
  accepted: { next: "on_the_way", label: "Start — on the way to customer" },
  on_the_way: { next: "vehicle_picked_up", label: "Picked up vehicle" },
  vehicle_picked_up: { next: "on_the_way_to_workshop", label: "On the way to workshop" },
  on_the_way_to_workshop: { next: "in_service", label: "Handed off at workshop" },
};

export const COLLEAGUE_RETURN_ACTIONS: Partial<Record<BookingStatus, { next: BookingStatus; label: string }>> = {
  return_from_workshop: { next: "return_on_the_way", label: "Leaving workshop with vehicle" },
  return_on_the_way: { next: "return_delivered", label: "Handed vehicle to customer" },
};

/** The run to show: an open one first, so a finished pickup never hides a new return. */
export function colleagueLeg(
  legs: BookingLegAssignment[] | undefined,
  userId: number,
): BookingLegAssignment | undefined {
  const mine = (legs ?? []).filter((a) => a.assigned_user === userId);
  return (
    mine.find((a) => a.status === "active") ??
    mine.find((a) => a.status === "pending") ??
    mine.filter((a) => a.status === "completed").sort((a, b) => b.id - a.id)[0]
  );
}

export function colleagueStepLabels(leg: BookingLeg): readonly string[] {
  return leg === "pickup_inbound" ? COLLEAGUE_INBOUND_STEPS : COLLEAGUE_RETURN_STEPS;
}

export function colleagueStepIndex(leg: BookingLeg, status: BookingStatus): number {
  if (leg === "pickup_inbound") {
    const map: Partial<Record<BookingStatus, number>> = {
      accepted: 0,
      on_the_way: 1,
      vehicle_picked_up: 2,
      on_the_way_to_workshop: 3,
      in_service: 4,
    };
    return map[status] ?? 0;
  }
  const map: Partial<Record<BookingStatus, number>> = {
    return_from_workshop: 0,
    return_on_the_way: 1,
    return_delivered: 2,
  };
  return map[status] ?? 0;
}

export function colleagueNextAction(
  leg: BookingLeg,
  status: BookingStatus,
): { next: BookingStatus; label: string } | undefined {
  if (leg === "pickup_inbound") return COLLEAGUE_INBOUND_ACTIONS[status];
  return COLLEAGUE_RETURN_ACTIONS[status];
}

export function colleagueRunTitle(leg: BookingLeg): string {
  if (leg === "parts_collect") return "Collect parts from the showroom";
  return leg === "pickup_inbound" ? "Pickup run (to workshop)" : "Return run (to customer)";
}

export function colleaguePayoutHint(assignment: BookingLegAssignment): string {
  if (assignment.status !== "completed") return "";
  const amt = assignment.payout_amount ?? "0";
  if (assignment.payout_paid_at) {
    return `Paid ₹${amt} on ${new Date(assignment.payout_paid_at).toLocaleString("en-IN")}`;
  }
  return `Run complete — owner will pay ₹${amt}`;
}