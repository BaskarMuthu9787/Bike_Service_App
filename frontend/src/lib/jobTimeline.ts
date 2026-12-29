import type { Booking, BookingStatus } from "../types";

/** UI-only step between bill approval and payment (pickup jobs). Not a backend status. */
export type VirtualTimelineStep = "delivery_method";

export type JobTimelineStep = BookingStatus | VirtualTimelineStep;

const VIRTUAL_DELIVERY: VirtualTimelineStep = "delivery_method";

export const JOB_STEP_LABELS: Record<JobTimelineStep, string> = {
  requested: "Requested",
  accepted: "Accepted",
  on_the_way: "On the way (to you)",
  vehicle_picked_up: "Vehicle picked up",
  on_the_way_to_workshop: "On the way to workshop",
  in_service: "In Service",
  awaiting_repair_approval: "Repair approval",
  repair_finished: "Repair finished",
  waiting_approval: "Bill approval",
  delivery_method: "Delivery method",
  completed: "Completed",
  payment_pending: "Payment pending",
  paid: "Paid",
  return_from_workshop: "Collecting from workshop",
  return_on_the_way: "On the way to you (return)",
  return_delivered: "Handed over to customer",
  closed: "Closed",
  rejected: "Rejected",
  timed_out: "Timed out",
  cancelled: "Cancelled",
};

const BASE_TIMELINE: BookingStatus[] = [
  "requested",
  "accepted",
  "on_the_way",
  "vehicle_picked_up",
  "on_the_way_to_workshop",
  "in_service",
  "awaiting_repair_approval",
  "repair_finished",
  "waiting_approval",
  "payment_pending",
  "paid",
  "return_from_workshop",
  "return_on_the_way",
  "return_delivered",
  "closed",
];

const DOORSTEP_RETURN = new Set(["return_to_pickup", "return_to_custom"]);

function baseFilteredTimeline(
  serviceMode: string,
  doorstepReturn: boolean,
): BookingStatus[] {
  if (serviceMode === "pickup" && doorstepReturn) {
    return BASE_TIMELINE;
  }
  if (serviceMode === "pickup") {
    return BASE_TIMELINE.filter(
      (s) =>
        s !== "return_from_workshop" &&
        s !== "return_on_the_way" &&
        s !== "return_delivered",
    );
  }
  return BASE_TIMELINE.filter(
    (s) =>
      s !== "vehicle_picked_up" &&
      s !== "on_the_way_to_workshop" &&
      s !== "return_from_workshop" &&
      s !== "return_on_the_way" &&
      s !== "return_delivered",
  );
}

/** Full job stepper including virtual delivery step for pickup service. */
export function buildJobDisplayTimeline(
  serviceMode: string,
  doorstepReturn: boolean,
): JobTimelineStep[] {
  const base = baseFilteredTimeline(serviceMode, doorstepReturn);
  const out: JobTimelineStep[] = [];
  for (const s of base) {
    out.push(s);
    if (serviceMode === "pickup" && s === "waiting_approval") {
      out.push(VIRTUAL_DELIVERY);
    }
  }
  return out;
}

export function jobTimelineIndex(
  status: BookingStatus,
  booking: Pick<Booking, "drop_mode" | "service_mode" | "requires_pickup">,
  steps: JobTimelineStep[],
): number {
  if (["rejected", "timed_out", "cancelled"].includes(status)) return -1;

  const serviceMode =
    booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  const delIdx = steps.indexOf(VIRTUAL_DELIVERY);
  const payIdx = steps.indexOf("payment_pending");

  if (
    serviceMode === "pickup" &&
    delIdx >= 0 &&
    ["waiting_approval", "payment_pending", "completed"].includes(status)
  ) {
    if (!booking.drop_mode) {
      return delIdx;
    }
    if (payIdx >= 0 && status !== "paid") {
      return payIdx;
    }
  }

  const mapped = status === "completed" ? "payment_pending" : status;
  return steps.indexOf(mapped);
}

export function isDoorstepReturnBooking(
  booking: Pick<Booking, "drop_mode" | "service_mode" | "requires_pickup">,
): boolean {
  const serviceMode =
    booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  return (
    serviceMode === "pickup" &&
    Boolean(booking.drop_mode && DOORSTEP_RETURN.has(booking.drop_mode))
  );
}