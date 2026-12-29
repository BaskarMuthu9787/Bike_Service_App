import type { BookingStatus } from "../types";

export const PIPELINE_STEPS = [
  { key: "assigned", label: "Assigned" },
  { key: "en_route", label: "On the way" },
  { key: "working", label: "In progress" },
  { key: "pay", label: "Pay" },
] as const;

const STATUS_STEP_INDEX: Record<BookingStatus, number> = {
  requested: 0,
  accepted: 0,
  on_the_way: 1,
  vehicle_picked_up: 1,
  on_the_way_to_workshop: 1,
  in_service: 2,
  awaiting_repair_approval: 2,
  repair_finished: 2,
  waiting_approval: 3,
  completed: 2,
  payment_pending: 3,
  return_from_workshop: 3,
  return_on_the_way: 3,
  return_delivered: 3,
  paid: 3,
  closed: 3,
  rejected: -1,
  timed_out: -1,
  cancelled: -1,
};

export function pipelineStepIndex(status: BookingStatus): number {
  return STATUS_STEP_INDEX[status] ?? 0;
}