import { useSnackbar } from "notistack";
import { useSettleBookingMutation } from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import { formatRupees } from "../lib/pricePreview";
import type { Booking } from "../types";
import { Button } from "./ui";

/** The advance already covers the bill: nothing to pay, and the rest comes back. */
export default function SettleBill({ booking, onDone }: { booking: Booking; onDone: () => void }) {
  const [settle, { isLoading }] = useSettleBookingMutation();
  const { enqueueSnackbar } = useSnackbar();
  const back = Number(booking.advance_paid) - Number(booking.total_amount);

  return (
    <div className="w-full space-y-2">
      <p className="m-0 text-sm">
        Your advance of {formatRupees(booking.advance_paid)} covers this bill of {formatRupees(booking.total_amount)}.
        {back > 0 ? ` The workshop will send ${formatRupees(back)} back to you.` : ""}
      </p>
      <Button
        type="button"
        disabled={isLoading}
        onClick={async () => {
          try {
            await settle(booking.id).unwrap();
            enqueueSnackbar("Bill accepted", { variant: "success" });
            onDone();
          } catch (e) {
            enqueueSnackbar(apiErrorDetail(e, "Could not accept the bill"), { variant: "error" });
          }
        }}
      >
        {isLoading ? "Saving…" : "Accept bill, nothing to pay"}
      </Button>
    </div>
  );
}
