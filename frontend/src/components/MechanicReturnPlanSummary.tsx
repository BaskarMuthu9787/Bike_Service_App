import type { Booking } from "../types";
import { DROP_MODE_LABELS, type DropMode } from "../types";
import { canPayFinal } from "../lib/finalBill";
import { Card } from "./ui";

type Props = {
  booking: Booking;
};

/** Owner view: customer return choice and km fee before/after customer pays. */
export default function MechanicReturnPlanSummary({ booking }: Props) {
  const serviceMode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  if (serviceMode !== "pickup") return null;

  const status = booking.status;
  const prePay = ["waiting_approval", "payment_pending", "completed"].includes(status);

  if (!prePay && !["paid", "return_from_workshop", "return_on_the_way", "return_delivered"].includes(status)) {
    return null;
  }

  const mode = booking.drop_mode as DropMode | undefined;
  const dropFee = Number(booking.drop_fee ?? 0);
  const dropKm = Number(booking.drop_distance_km ?? 0);

  return (
    <Card className="p-4 space-y-2 text-sm border-dashed border-[var(--color-forest)]/50">
      <h3 className="font-semibold m-0">Customer return plan</h3>
      {!mode && prePay && (
        <p className="m-0 text-amber-800 dark:text-amber-200">
          Waiting for customer to choose delivery method — final payment is blocked until then.
        </p>
      )}
      {mode && (
        <>
          <p className="m-0">
            <strong>{DROP_MODE_LABELS[mode]}</strong>
            {prePay && !canPayFinal(booking) ? " (saving…)" : ""}
          </p>
          {mode === "return_to_custom" && booking.drop_address_line && (
            <p className="m-0 text-muted">Drop: {booking.drop_address_line}</p>
          )}
          {mode === "return_to_pickup" && (
            <p className="m-0 text-muted">
              Drop: customer pickup address ({booking.address_line})
            </p>
          )}
          <p className="m-0">
            Return delivery fee on bill: <strong>₹{dropFee.toFixed(2)}</strong>
            {dropKm > 0 ? ` (${dropKm} km)` : mode === "workshop_pickup" ? " (none)" : ""}
          </p>
          {prePay && (
            <p className="text-xs text-muted m-0">
              Locked on bill before payment. You can override fees in owner bill editor if road km
              differs.
            </p>
          )}
        </>
      )}
    </Card>
  );
}