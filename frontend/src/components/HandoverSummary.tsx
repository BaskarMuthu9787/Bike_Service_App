import { handoverPending } from "../lib/handover";
import type { Booking } from "../types";
import { Card } from "./ui";

export default function HandoverSummary({
  booking,
  isCustomer = false,
}: {
  booking: Booking;
  isCustomer?: boolean;
}) {
  const verified = (booking.handovers ?? []).filter((h) => h.verified_at);
  const waiting = isCustomer && handoverPending(booking) && booking.handovers?.some((h) => !h.verified_at);
  if (waiting) {
    return (
      <Card className="p-4 text-sm border-amber-500/40 bg-amber-500/10">
        <p>
          Your handover OTP is in Notifications (bell icon). Share it only when the person is with
          you and the vehicle details are right.
        </p>
      </Card>
    );
  }
  if (verified.length === 0) return null;
  return (
    <Card className="p-4 text-sm space-y-2">
      <h3 className="font-semibold">Handover record</h3>
      {verified.map((h) => (
        <p key={h.id} className="m-0">
          <strong>{h.leg_label}:</strong> {h.odometer_km} km · fuel {h.fuel_level_label} ·{" "}
          {h.photo_ids.length} photos · OTP verified{" "}
          {new Date(h.verified_at as string).toLocaleString("en-IN")}
        </p>
      ))}
    </Card>
  );
}
