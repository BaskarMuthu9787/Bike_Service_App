import { useState } from "react";
import { useSnackbar } from "notistack";
import {
  useConfirmRefundReceivedMutation,
  useMarkRefundSentMutation,
  useReportRefundMissingMutation,
} from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import type { Booking, RefundRequest } from "../types";
import { Button, Card, Field } from "./ui";

type Role = "customer" | "mechanic";

function statusText(refund: RefundRequest, role: Role): string {
  const amount = `₹${refund.amount}`;
  switch (refund.status) {
    case "due":
      if (refund.payer === "platform") return `${amount} will be refunded by our team.`;
      return role === "customer"
        ? `The workshop has to send back ${amount} of your advance.`
        : `Send ${amount} back to the customer by UPI, then mark it as sent.`;
    case "sent":
      return role === "customer"
        ? `The workshop says ${amount} was sent. Confirm once it is in your account.`
        : `${amount} marked as sent. Waiting for the customer to confirm.`;
    case "confirmed":
      return `${amount} refunded and confirmed.`;
    default:
      return `${amount} refunded by our team.`;
  }
}

export default function RefundCard({
  booking,
  role,
  onChanged,
}: {
  booking: Booking;
  role: Role;
  onChanged?: () => void;
}) {
  const refunds = booking.refund_requests ?? [];
  if (refunds.length === 0) return null;
  return (
    <Card className="p-4 space-y-4">
      <h3 className="font-semibold">Advance refund</h3>
      {refunds.map((refund) => (
        <RefundRow key={refund.id} refund={refund} role={role} onChanged={onChanged} />
      ))}
    </Card>
  );
}

function RefundRow({
  refund,
  role,
  onChanged,
}: {
  refund: RefundRequest;
  role: Role;
  onChanged?: () => void;
}) {
  const { enqueueSnackbar } = useSnackbar();
  const [reference, setReference] = useState("");
  const [markSent, { isLoading: sending }] = useMarkRefundSentMutation();
  const [confirmReceived, { isLoading: confirming }] = useConfirmRefundReceivedMutation();
  const [reportMissing, { isLoading: reporting }] = useReportRefundMissingMutation();

  const run = async (action: () => Promise<unknown>, success: string) => {
    try {
      await action();
      enqueueSnackbar(success, { variant: "success" });
      onChanged?.();
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not update the refund"), { variant: "error" });
    }
  };

  return (
    <div className="space-y-3 text-sm">
      <p>{statusText(refund, role)}</p>
      {refund.reference && <p className="text-xs text-muted">Reference: {refund.reference}</p>}
      {role === "mechanic" && refund.status === "due" && refund.payer === "workshop" && (
        <>
          <Field
            label="UPI reference (optional)"
            name={`refund-reference-${refund.id}`}
            value={reference}
            maxLength={64}
            onChange={(e) => setReference(e.target.value)}
          />
          <Button
            type="button"
            disabled={sending}
            onClick={() =>
              run(() => markSent({ id: refund.id, reference }).unwrap(), "Refund marked as sent")
            }
          >
            {sending ? "Saving…" : `I have sent ₹${refund.amount}`}
          </Button>
        </>
      )}
      {role === "customer" && refund.status === "sent" && (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={confirming || reporting}
            onClick={() => run(() => confirmReceived(refund.id).unwrap(), "Refund confirmed")}
          >
            {confirming ? "Saving…" : `I received ₹${refund.amount}`}
          </Button>
          <Button
            type="button"
            variant="secondary"
            disabled={confirming || reporting}
            onClick={() =>
              run(
                () => reportMissing(refund.id).unwrap(),
                "The workshop and our team have been told",
              )
            }
          >
            {reporting ? "Saving…" : "I did not receive it"}
          </Button>
        </div>
      )}
    </div>
  );
}
