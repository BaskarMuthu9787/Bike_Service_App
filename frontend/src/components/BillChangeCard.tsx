import { useSnackbar } from "notistack";
import { useApproveChangedBillMutation } from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import type { Booking } from "../types";
import { Button, Card } from "./ui";

type Props = {
  booking: Booking;
  role: "customer" | "mechanic";
  onAccepted?: () => void;
};

export default function BillChangeCard({ booking, role, onAccepted }: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const [approveBill, { isLoading }] = useApproveChangedBillMutation();
  if (!booking.bill_change_pending) return null;

  if (role === "mechanic") {
    return (
      <Card className="p-4 text-sm border-amber-500/40 bg-amber-500/10">
        <p>
          You raised this bill. The customer must accept ₹{booking.total_amount} before they can pay.
        </p>
      </Card>
    );
  }

  return (
    <Card className="p-4 space-y-3 border-amber-500/40 bg-amber-500/10">
      <h3 className="font-semibold">The bill changed — review it again</h3>
      <p className="text-sm">
        Your mechanic changed the bill after sending it. Check the items below. The new total is ₹
        {booking.total_amount}. Payment stays locked until you accept it.
      </p>
      <Button
        type="button"
        disabled={isLoading}
        onClick={async () => {
          try {
            await approveBill(booking.id).unwrap();
            enqueueSnackbar("New bill accepted — you can pay now", { variant: "success" });
            onAccepted?.();
          } catch (e) {
            enqueueSnackbar(apiErrorDetail(e, "Could not accept the bill"), { variant: "error" });
          }
        }}
      >
        {isLoading ? "Saving…" : `Accept new bill (₹${booking.total_amount})`}
      </Button>
    </Card>
  );
}
