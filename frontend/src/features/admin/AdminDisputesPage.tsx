import { useState } from "react";
import { Link } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useAdminDisputesQuery,
  useAdminOpenRefundsQuery,
  useDecideDisputeMutation,
  useRefundByAdminMutation,
} from "../../app/api";
import { Button, Card, EmptyState, Field, LoadingState, PageHeader } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { STATUS_LABELS, type PaymentDispute, type RefundRequest } from "../../types";

export default function AdminDisputesPage() {
  const { data: disputes = [], isLoading, isError, refetch } = useAdminDisputesQuery();
  const { data: refunds = [] } = useAdminOpenRefundsQuery();

  if (isLoading) return <LoadingState label="Loading disputes" />;
  if (isError) {
    return (
      <EmptyState
        title="Could not load disputes"
        action={
          <Button type="button" onClick={() => refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="space-y-8 animate-fade-up">
      <section>
        <PageHeader
          title="Payment disputes"
          subtitle="The customer reported a UPI payment and the workshop did not confirm it in time"
        />
        {disputes.length === 0 ? (
          <EmptyState title="No open disputes" />
        ) : (
          <ul className="space-y-3 m-0 p-0 list-none">
            {disputes.map((dispute) => (
              <DisputeRow key={dispute.id} dispute={dispute} />
            ))}
          </ul>
        )}
      </section>

      <section>
        <h2 className="font-display text-xl font-semibold mb-3">Open advance refunds</h2>
        {refunds.length === 0 ? (
          <p className="text-sm text-muted">No refunds are waiting.</p>
        ) : (
          <ul className="space-y-2 m-0 p-0 list-none">
            {refunds.map((refund) => (
              <RefundRow key={refund.id} refund={refund} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RefundRow({ refund }: { refund: RefundRequest }) {
  const { enqueueSnackbar } = useSnackbar();
  const [refundByAdmin, { isLoading }] = useRefundByAdminMutation();
  const [open, setOpen] = useState(false);
  const [reference, setReference] = useState("");
  const byWorkshop = refund.payer === "workshop";

  const save = async () => {
    try {
      await refundByAdmin({ id: refund.id, reference: reference.trim() }).unwrap();
      enqueueSnackbar("Refund recorded and customer told", { variant: "success" });
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not refund"), { variant: "error" });
    }
  };

  return (
    <li className="ui-card p-3 text-sm space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link to={`/bookings/${refund.booking}`} className="font-semibold">
          {refund.booking_number}
        </Link>
        <span>
          ₹{refund.amount} · {byWorkshop ? "workshop pays" : "platform pays"} ·{" "}
          {refund.status === "sent" ? "sent, waiting for customer" : "not sent yet"}
          {refund.status === "due" && refund.escalated_at ? (
            <strong className="text-red-700 dark:text-red-300"> · needs action</strong>
          ) : null}
        </span>
      </div>
      {open ? (
        <div className="space-y-3">
          <p className="m-0 text-muted">
            {byWorkshop
              ? `The workshop holds this money. Send ₹${refund.amount} to the customer yourself first, then record it here.`
              : `This returns ₹${refund.amount} to the customer through Razorpay.`}
          </p>
          {byWorkshop && (
            <Field
              label="UPI reference of your transfer"
              name={`admin-refund-reference-${refund.id}`}
              value={reference}
              maxLength={64}
              onChange={(e) => setReference(e.target.value)}
            />
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              disabled={isLoading || (byWorkshop && reference.trim().length < 3)}
              onClick={save}
            >
              {isLoading
                ? "Saving…"
                : byWorkshop
                  ? `I have sent ₹${refund.amount}`
                  : `Refund ₹${refund.amount} now`}
            </Button>
            <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          Refund the customer
        </Button>
      )}
    </li>
  );
}

function DisputeRow({ dispute }: { dispute: PaymentDispute }) {
  const { enqueueSnackbar } = useSnackbar();
  const [decide, { isLoading }] = useDecideDisputeMutation();
  const [action, setAction] = useState<"confirm" | "reject" | null>(null);
  const [note, setNote] = useState("");

  const save = async () => {
    if (!action) return;
    try {
      await decide({ id: dispute.id, decision: action, note: note.trim() }).unwrap();
      enqueueSnackbar(action === "confirm" ? "Payment confirmed" : "Payment rejected", {
        variant: "success",
      });
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save the decision"), { variant: "error" });
    }
  };

  return (
    <li>
      <Card className="p-4 space-y-3 text-sm">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <Link to={`/bookings/${dispute.booking_id}`} className="font-semibold">
              {dispute.booking_number}
            </Link>
            <p className="text-muted">
              {STATUS_LABELS[dispute.booking_status]} · {dispute.payment.purpose} payment
            </p>
          </div>
          <p className="font-display text-xl font-bold">₹{dispute.payment.amount}</p>
        </div>
        <p>
          Customer: {dispute.customer_name}
          {dispute.customer_phone ? ` · ${dispute.customer_phone}` : ""}
          <br />
          Workshop: {dispute.mechanic_name || "—"}
          {dispute.mechanic_phone ? ` · ${dispute.mechanic_phone}` : ""}
          <br />
          Reported:{" "}
          {dispute.payment.customer_reported_at
            ? new Date(dispute.payment.customer_reported_at).toLocaleString("en-IN")
            : "—"}
        </p>
        {action ? (
          <div className="space-y-3">
            <Field
              label={action === "reject" ? "Reason (both sides see this)" : "Note (optional)"}
              name={`dispute-note-${dispute.id}`}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
            />
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant={action === "reject" ? "danger" : "primary"}
                disabled={isLoading || (action === "reject" && note.trim().length < 3)}
                onClick={save}
              >
                {isLoading
                  ? "Saving…"
                  : action === "confirm"
                    ? `Confirm ₹${dispute.payment.amount} was received`
                    : "Reject payment"}
              </Button>
              <Button type="button" variant="secondary" onClick={() => setAction(null)}>
                Back
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={() => setAction("confirm")}>
              Payment received
            </Button>
            <Button type="button" variant="secondary" onClick={() => setAction("reject")}>
              Not received
            </Button>
          </div>
        )}
      </Card>
    </li>
  );
}
