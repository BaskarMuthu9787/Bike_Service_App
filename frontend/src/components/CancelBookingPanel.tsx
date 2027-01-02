import { useState } from "react";
import { useSnackbar } from "notistack";
import { useCancelBookingMutation, useCancelQuoteQuery } from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import { cancelCostLines, cancelCostSummary } from "../lib/cancelBooking";
import type { Booking } from "../types";
import { Button } from "./ui";

type Props = {
  booking: Booking;
  isCustomer: boolean;
  onCancelled: () => void;
};

/** The customer always sees what cancelling costs before they can confirm it. */
export default function CancelBookingPanel({ booking, isCustomer, onCancelled }: Props) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [cancelBooking, { isLoading: cancelling }] = useCancelBookingMutation();
  const {
    currentData: quote,
    isError,
    refetch,
  } = useCancelQuoteQuery(
    { id: booking.id, status: booking.status, advancePaid: booking.advance_paid, parts: booking.car_parts?.map((p) => p.status).join() },
    { skip: !isCustomer, refetchOnMountOrArgChange: true },
  );
  const { enqueueSnackbar } = useSnackbar();

  const confirm = async () => {
    try {
      await cancelBooking({ id: booking.id, reason, agreedTotal: isCustomer ? quote?.total : undefined }).unwrap();
      enqueueSnackbar("Booking cancelled", { variant: "success" });
      setOpen(false);
      onCancelled();
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Cancel failed"), { variant: "error" });
      // The cost may have changed while this page was open.
      if (isCustomer) refetch();
    }
  };

  if (!open) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          Cancel booking
        </Button>
        {isCustomer && quote && (
          <span className="text-xs text-muted">{cancelCostSummary(quote)}</span>
        )}
      </div>
    );
  }

  return (
    <div className="w-full space-y-3">
      {isCustomer && (
        <div
          role="status"
          className="rounded-xl border border-[var(--color-amber)]/50 bg-amber-50/80 dark:bg-amber-950/20 p-3 text-sm space-y-1"
        >
          {quote ? (
            <>
              <p className="m-0 font-semibold">{cancelCostSummary(quote)}</p>
              {(quote.lines ?? []).map((line) => (
                <p key={line.label} className="m-0 flex justify-between gap-3">
                  <span>{line.label}</span>
                  <span className="tabular-nums">₹{line.amount}</span>
                </p>
              ))}
              {cancelCostLines(quote).map((line) => (
                <p key={line} className="m-0">
                  {line}
                </p>
              ))}
            </>
          ) : isError ? (
            <p className="m-0">
              Could not load the cancellation cost.{" "}
              <button type="button" className="underline font-semibold" onClick={() => refetch()}>
                Try again
              </button>
            </p>
          ) : (
            <p className="m-0">Checking the cancellation cost…</p>
          )}
        </div>
      )}
      <input
        className="ui-field text-sm"
        aria-label="Cancel reason"
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Cancel reason"
      />
      <div className="flex flex-wrap gap-2">
        <Button type="button" disabled={cancelling || (isCustomer && !quote)} onClick={confirm}>
          {cancelling
            ? "Cancelling…"
            : isCustomer && quote && Number(quote.total) > 0
              ? `Confirm cancel · ₹${quote.total}`
              : "Confirm cancel"}
        </Button>
        <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
          Keep booking
        </Button>
      </div>
    </div>
  );
}
