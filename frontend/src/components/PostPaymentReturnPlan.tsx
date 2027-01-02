import type { Booking } from "../types";
import { DROP_MODE_LABELS, type DropMode, type BookingStatus } from "../types";
import { Card } from "./ui";

type Props = {
  booking: Booking;
  role: "customer" | "mechanic";
};

export default function PostPaymentReturnPlan({ booking, role }: Props) {
  const status = booking.status as BookingStatus;
  const serviceMode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  if (serviceMode !== "pickup") return null;
  if (
    !booking.cancellation_return_pending &&
    !["paid", "return_from_workshop", "return_on_the_way", "return_delivered"].includes(status)
  ) {
    return null;
  }
  if (!booking.drop_mode) return null;

  const mode = booking.drop_mode as DropMode;
  const isDoorstep = mode === "return_to_pickup" || mode === "return_to_custom";

  let mechanicNext = "";
  let customerNext = "";

  if (mode === "workshop_pickup") {
    mechanicNext =
      "Customer elected workshop pickup. Hand over the vehicle at your workshop, then tap Mark closed.";
    customerNext = "Collect your vehicle from the workshop. The mechanic will close the job after handover.";
  } else if (isDoorstep) {
    mechanicNext = booking.cancellation_return_pending
      ? "This job was cancelled. Return the vehicle to the customer, assign a colleague or self-run, then complete return legs."
      : "Customer paid for doorstep return. Tap Start return delivery, assign a colleague or self-run, then complete return legs.";
    customerNext = booking.cancellation_return_pending
      ? "This job was cancelled. Your vehicle will be returned to the pickup address. Track the runner when they share the trip."
      : "Your vehicle will be delivered to the address you chose before payment. Track the runner when they share the trip.";
    if (mode === "return_to_custom" && booking.drop_address_line) {
      customerNext += ` Drop: ${booking.drop_address_line}.`;
    }
  }

  if (isDoorstep && status === "return_delivered") {
    mechanicNext = "The vehicle is back with the customer. Tap Mark Closed to finish the job.";
    customerNext = "Your vehicle was handed back to you. The workshop will close the job.";
  }

  const text = role === "mechanic" ? mechanicNext : customerNext;

  return (
    <Card className="p-4 space-y-2 border-2 border-[var(--color-forest)]/40 bg-[var(--color-mint)]/10">
      <h3 className="font-semibold text-sm m-0">
        {booking.cancellation_return_pending
          ? "Return plan (after cancellation)"
          : "Return plan (confirmed before payment)"}
      </h3>
      <p className="text-sm m-0">
        <strong>{DROP_MODE_LABELS[mode]} — </strong>
        {text}
      </p>
      {isDoorstep && (
        <p className="text-xs text-muted m-0">
          Return delivery fee charged: ₹{Number(booking.drop_fee ?? 0).toFixed(2)}
          {Number(booking.drop_distance_km ?? 0) > 0 ? ` (${booking.drop_distance_km} km)` : ""}
        </p>
      )}
    </Card>
  );
}