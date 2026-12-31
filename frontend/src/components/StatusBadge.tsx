import { STATUS_LABELS, type BookingStatus } from "../types";

const colors: Record<string, string> = {
  requested: "bg-amber-500/20 text-amber-900 dark:text-amber-200",
  accepted: "bg-sky-500/20 text-sky-900 dark:text-sky-200",
  on_the_way: "bg-indigo-500/20 text-indigo-900 dark:text-indigo-200",
  vehicle_picked_up: "bg-violet-500/20 text-violet-900 dark:text-violet-200",
  on_the_way_to_workshop: "bg-sky-500/20 text-sky-900 dark:text-sky-200",
  in_service: "bg-blue-500/20 text-blue-900 dark:text-blue-200",
  awaiting_repair_approval: "bg-violet-500/20 text-violet-900 dark:text-violet-200",
  repair_finished: "bg-teal-500/20 text-teal-900 dark:text-teal-200",
  waiting_approval: "bg-orange-500/20 text-orange-900 dark:text-orange-200",
  completed: "bg-emerald-500/20 text-emerald-900 dark:text-emerald-200",
  payment_pending: "bg-yellow-500/20 text-yellow-900 dark:text-yellow-200",
  paid: "bg-green-500/20 text-green-900 dark:text-green-200",
  return_from_workshop: "bg-cyan-500/20 text-cyan-900 dark:text-cyan-200",
  return_on_the_way: "bg-teal-500/20 text-teal-900 dark:text-teal-200",
  return_delivered: "bg-emerald-500/20 text-emerald-900 dark:text-emerald-200",
  closed: "bg-slate-500/20 text-slate-800 dark:text-slate-200",
  rejected: "bg-red-500/20 text-red-900 dark:text-red-200",
  timed_out: "bg-orange-500/20 text-orange-900 dark:text-orange-200",
  cancelled: "bg-gray-500/20 text-gray-800 dark:text-gray-200",
};

export default function StatusBadge({ status }: { status: BookingStatus | string }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-2.5 py-1 text-sm font-semibold leading-none ${colors[status] || "bg-gray-500/20"}`}
    >
      {STATUS_LABELS[status as BookingStatus] || String(status).replace(/_/g, " ")}
    </span>
  );
}
