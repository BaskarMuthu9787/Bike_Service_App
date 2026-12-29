import { useState } from "react";
import { Link } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useAdminDisputesQuery,
  useAdminOpenRefundsQuery,
  useDecideDisputeMutation,
} from "../../app/api";
import { Button, Card, EmptyState, Field, LoadingState, PageHeader } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { STATUS_LABELS, type PaymentDispute } from "../../types";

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
              <li key={refund.id} className="ui-card p-3 text-sm flex flex-wrap justify-between gap-2">
                <Link to={`/bookings/${refund.booking}`} className="font-semibold">
                  {refund.booking_number}
                </Link>
                <span>
                  ₹{refund.amount} · {refund.payer === "platform" ? "platform pays" : "workshop pays"} ·{" "}
                  {refund.status === "sent" ? "sent, waiting for customer" : "not sent yet"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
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
