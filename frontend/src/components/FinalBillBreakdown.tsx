import type { Booking } from "../types";
import { buildFinalBillSections, paidLabel, canPayFinal } from "../lib/finalBill";
import { DROP_MODE_LABELS, type DropMode } from "../types";
import { Card } from "./ui";

function Section({
  title,
  lines,
  highlight,
}: {
  title: string;
  lines: { id: string; label: string; detail?: string; amount: number; muted?: boolean }[];
  highlight?: boolean;
}) {
  if (lines.length === 0) return null;
  return (
    <div
      className={`rounded-xl border p-3 space-y-2 ${
        highlight
          ? "border-[var(--color-leaf)] bg-[var(--color-mint)]/15"
          : "border-[var(--color-border)] bg-[var(--color-sand)]/40"
      }`}
    >
      <h4 className="text-xs font-bold uppercase tracking-wide text-muted m-0">{title}</h4>
      <ul className="m-0 p-0 list-none space-y-1.5 text-sm">
        {lines.map((line) => (
          <li
            key={line.id}
            className={`flex justify-between gap-3 ${line.muted ? "opacity-60" : ""}`}
          >
            <span>
              <span className="font-medium">{line.label}</span>
              {line.detail && (
                <span className="block text-xs text-muted font-normal">{line.detail}</span>
              )}
            </span>
            <span className="font-semibold tabular-nums shrink-0">₹{line.amount.toFixed(2)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

type Props = {
  booking: Booking;
  showReturnReminder?: boolean;
};

export default function FinalBillBreakdown({ booking, showReturnReminder = true }: Props) {
  const bill = buildFinalBillSections(booking);
  const serviceMode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  const returnChosen = Boolean(booking.drop_mode);
  const payReady = canPayFinal(booking);

  return (
    <Card className="p-4 space-y-4 border-2 border-[var(--color-leaf)]/30">
      <div>
        <h3 className="font-semibold m-0">Final bill breakdown</h3>
        <p className="text-xs text-muted mt-1 mb-0">
          All charges that make up your total — logistics, approved work, taxes, and fees.
        </p>
      </div>

      {serviceMode === "pickup" && showReturnReminder && (
        <div
          className={`rounded-lg px-3 py-2 text-sm border ${
            returnChosen
              ? "border-[var(--color-leaf)] bg-[var(--color-mint)]/20"
              : "border-amber-500/50 bg-amber-500/10"
          }`}
        >
          <strong>Return type {returnChosen ? "locked" : "required"}: </strong>
          {returnChosen
            ? DROP_MODE_LABELS[booking.drop_mode as DropMode] ?? booking.drop_mode
            : "Choose workshop pickup or doorstep delivery below before paying."}
          {returnChosen && serviceMode === "pickup" && (
            <span className="block text-xs mt-1 text-muted">
              Return journey: ₹{Number(booking.drop_fee ?? 0).toFixed(2)}
              {Number(booking.drop_distance_km ?? 0) > 0
                ? ` (${booking.drop_distance_km} km)`
                : booking.drop_mode === "workshop_pickup"
                  ? " (no delivery)"
                  : ""}
            </span>
          )}
        </div>
      )}

      <div className="grid gap-3">
        <Section title="Logistics" lines={bill.logistics} highlight={serviceMode === "pickup"} />
        <Section title="Labour (approved work)" lines={bill.labour} />
        <Section title="Parts & spares" lines={bill.parts} />
        <Section title="Other charges" lines={bill.other} />
        {bill.repairsReference.length > 0 && (
          <Section title="Repair approval reference" lines={bill.repairsReference} />
        )}
      </div>

      <div className="rounded-xl border border-[var(--color-border)] p-3 space-y-1 text-sm bg-[var(--color-forest)]/5">
        <TotalsRow label="Work + logistics subtotal" value={bill.subtotal} />
        <TotalsRow label={`GST (${bill.gstPercent}%)`} value={bill.gstAmount} />
        <TotalsRow label={`Platform fee (${bill.platformPercent}%)`} value={bill.platformFee} />
        {bill.discount > 0 && (
          <TotalsRow label="Discount" value={-bill.discount} className="text-[var(--color-leaf)]" />
        )}
        <TotalsRow label="Grand total" value={bill.total} strong />
        {bill.advance > 0 && (
          <TotalsRow label={paidLabel(booking)} value={-bill.advance} className="text-muted" />
        )}
        <TotalsRow
          label="Amount due now"
          value={bill.due}
          strong
          className="text-[var(--color-forest)] text-base"
        />
      </div>

      {!payReady && (
        <p className="text-xs font-semibold text-amber-800 dark:text-amber-200 m-0">
          {booking.bill_change_pending
            ? "Final payment is blocked until the customer accepts this bill."
            : "Final payment is blocked until return delivery type is saved."}
        </p>
      )}
    </Card>
  );
}

function TotalsRow({
  label,
  value,
  strong,
  className,
}: {
  label: string;
  value: number;
  strong?: boolean;
  className?: string;
}) {
  const prefix = value < 0 ? "-₹" : "₹";
  const abs = Math.abs(value).toFixed(2);
  return (
    <div className={`flex justify-between gap-2 ${strong ? "font-bold" : ""} ${className ?? ""}`}>
      <span>{label}</span>
      <span className="tabular-nums">
        {prefix}
        {abs}
      </span>
    </div>
  );
}