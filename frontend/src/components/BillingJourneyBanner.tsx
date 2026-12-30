import type { Booking } from "../types";
import {
  activeBillingJourneyStep,
  billingJourneySteps,
  billEditPhase,
  billEditPhaseMessage,
} from "../lib/billingJourney";
import { Card } from "./ui";

type Props = {
  booking: Booking;
  isOwner?: boolean;
};

export default function BillingJourneyBanner({ booking, isOwner }: Props) {
  const steps = billingJourneySteps(booking);
  const active = activeBillingJourneyStep(booking);
  const phase = billEditPhase(booking.status as import("../types").BookingStatus);
  const inBillingPhase = [
    "in_service",
    "awaiting_repair_approval",
    "repair_finished",
    "waiting_approval",
    "payment_pending",
    "completed",
    "paid",
    "return_from_workshop",
    "return_on_the_way",
    "return_delivered",
  ].includes(booking.status);

  if (!inBillingPhase) return null;

  return (
    <Card className="p-4 space-y-3 border border-[var(--color-leaf)]/40">
      <h3 className="font-semibold text-sm m-0">Billing &amp; delivery workflow</h3>
      <ol className="m-0 p-0 list-none flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {steps.map((step) => {
          const isActive = step.id === active;
          const activeIdx = steps.findIndex((s) => s.id === active);
          const stepIdx = steps.findIndex((s) => s.id === step.id);
          const isDone = activeIdx > stepIdx;
          return (
            <li
              key={step.id}
              className={`flex-1 min-w-[140px] rounded-lg border px-3 py-2 text-xs ${
                isActive
                  ? "border-[var(--color-forest)] bg-[var(--color-forest)] text-white"
                  : isDone
                    ? "border-[var(--color-leaf)] bg-[var(--color-mint)]/25"
                    : "border-[var(--color-border)] opacity-70"
              }`}
            >
              <span className="font-bold block">{step.label}</span>
              <span className={isActive ? "opacity-90" : "text-muted"}>{step.description}</span>
            </li>
          );
        })}
      </ol>
      {isOwner && phase !== "locked" && (
        <p className="text-xs m-0 pt-2 border-t border-[var(--color-border)]">
          <strong>Owner edit: </strong>
          {billEditPhaseMessage(phase)}
        </p>
      )}
    </Card>
  );
}