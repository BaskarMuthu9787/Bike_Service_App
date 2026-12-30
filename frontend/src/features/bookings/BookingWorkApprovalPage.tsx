import LoadError from "../../components/LoadError";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useDecideRepairsMutation,
  useGetBookingQuery,
  useSubmitRepairProposalMutation,
} from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import BookingUnavailable from "../../components/BookingUnavailable";
import { bookingGone } from "../../lib/apiError";
import StatusBadge from "../../components/StatusBadge";
import { Button, Card, LoadingState, PageHeader } from "../../components/ui";
import { hasApprovedRepairs } from "../../lib/repairApproval";
import { REPAIR_WORK_TYPES, repairWorkLabel } from "../../lib/repairWorkTypes";
import type { BookingRepairOption } from "../../types";

type DraftLine = {
  work_type: string;
  description: string;
  labour_amount: string;
  parts_amount: string;
};

const emptyLine = (): DraftLine => ({
  work_type: "oil_change",
  description: "",
  labour_amount: "",
  parts_amount: "",
});

export default function BookingWorkApprovalPage() {
  const { id } = useParams();
  const bookingId = Number(id);
  const user = useAppSelector((s) => s.auth.user);
  const { enqueueSnackbar } = useSnackbar();
  const { data: booking, isLoading, error, refetch } = useGetBookingQuery(bookingId, {
    skip: !Number.isFinite(bookingId),
  });
  const [submitProposal, { isLoading: submitting }] = useSubmitRepairProposalMutation();
  const [decideRepairs, { isLoading: deciding }] = useDecideRepairsMutation();
  const [lines, setLines] = useState<DraftLine[]>([emptyLine(), emptyLine()]);
  const [customerChoices, setCustomerChoices] = useState<Record<number, "approve" | "defer">>({});

  const isOwner =
    user?.role === "mechanic" && booking?.mechanic_detail?.user?.id === user.id;
  const isCustomer = user?.role === "customer" && booking?.customer === user.id;

  const pendingOptions = useMemo(
    () => booking?.repair_options?.filter((o) => o.customer_decision === "pending") ?? [],
    [booking?.repair_options],
  );
  const decidedOptions = useMemo(
    () => booking?.repair_options?.filter((o) => o.customer_decision !== "pending") ?? [],
    [booking?.repair_options],
  );

  if (!Number.isFinite(bookingId)) {
    return <p className="p-4 text-sm">Invalid booking id</p>;
  }
  if (bookingGone(error)) return <BookingUnavailable />;
  if (error && !booking) return <LoadError onRetry={refetch} />;
  if (isLoading || !booking) return <LoadingState label="Loading repair approval" />;

  const status = booking.status;
  const mechanicDraft = status === "in_service" || status === "awaiting_repair_approval";
  const customerReview = status === "awaiting_repair_approval";
  const allDeferred =
    pendingOptions.length > 0 && pendingOptions.every((o) => customerChoices[o.id] === "defer");

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-4 animate-fade-up">
      <PageHeader
        title="Repair approval"
        subtitle={`${booking.booking_number} — choose what to fix now`}
        actions={
          <div className="flex flex-wrap gap-2 items-center">
            <StatusBadge status={status} />
            <Link to={`/bookings/${booking.id}`} className="ui-btn ui-btn-secondary text-xs no-underline">
              Back to booking
            </Link>
          </div>
        }
      />

      <Card className="p-4 text-sm space-y-2">
        <p className="m-0 opacity-80">{booking.issue_description}</p>
        <p className="m-0 text-xs text-muted">
          After inspection in the workshop, the mechanic lists recommended jobs with indicative labour and
          parts cost. You approve only what you want done now; the rest can wait.
        </p>
      </Card>

      {isOwner && mechanicDraft && (
        <Card className="p-0 overflow-x-auto">
          <div className="px-4 pt-4 pb-2">
            <h3 className="font-semibold m-0">Mechanic — inspection list</h3>
          </div>
          <table className="ui-table w-full text-sm">
            <thead className="border-b border-[var(--color-border)] opacity-70">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">#</th>
                <th scope="col" className="px-3 py-2 text-left">Job</th>
                <th scope="col" className="px-3 py-2 text-left">Notes</th>
                <th scope="col" className="px-3 py-2 text-right">Labour ₹</th>
                <th scope="col" className="px-3 py-2 text-right">Parts ₹</th>
                <th scope="col" className="px-3 py-2 text-right">Total ₹</th>
                <th scope="col" className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => {
                const total = (Number(line.labour_amount) || 0) + (Number(line.parts_amount) || 0);
                return (
                  <tr key={idx} className="border-b border-[var(--color-border)] align-top">
                    <td className="px-3 py-2">{idx + 1}</td>
                    <td className="px-3 py-2 min-w-[180px]">
                      <select
                        className="ui-field"
                        value={line.work_type}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...next[idx], work_type: e.target.value };
                          setLines(next);
                        }}
                      >
                        {REPAIR_WORK_TYPES.map((w) => (
                          <option key={w.value} value={w.value}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 min-w-[140px]">
                      <input
                        className="ui-field"
                        placeholder={line.work_type === "custom" ? "Required for other" : "Optional"}
                        value={line.description}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setLines(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 w-28">
                      <input
                        className="ui-field text-right"
                        type="number"
                        min={0}
                        value={line.labour_amount}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...next[idx], labour_amount: e.target.value };
                          setLines(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 w-28">
                      <input
                        className="ui-field text-right"
                        type="number"
                        min={0}
                        value={line.parts_amount}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...next[idx], parts_amount: e.target.value };
                          setLines(next);
                        }}
                      />
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{total.toFixed(2)}</td>
                    <td className="px-3 py-2">
                      <Button
                        type="button"
                        variant="ghost"
                        className="text-xs"
                        disabled={lines.length < 2}
                        onClick={() => setLines(lines.filter((_, i) => i !== idx))}
                      >
                        Remove
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-2 p-4">
            <Button type="button" variant="secondary" onClick={() => setLines([...lines, emptyLine()])}>
              Add another job
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={async () => {
                const items = lines
                  .filter(
                    (l) =>
                      Number(l.labour_amount) > 0 ||
                      Number(l.parts_amount) > 0 ||
                      l.work_type === "custom",
                  )
                  .map((l) => ({
                    work_type: l.work_type,
                    description: l.description,
                    labour_amount: Number(l.labour_amount) || 0,
                    parts_amount: Number(l.parts_amount) || 0,
                  }));
                if (items.length < 1) {
                  enqueueSnackbar("Add at least one job with cost", { variant: "warning" });
                  return;
                }
                try {
                  await submitProposal({ id: booking.id, items }).unwrap();
                  enqueueSnackbar("Sent to customer for approval", { variant: "success" });
                  refetch();
                } catch (e: unknown) {
                  const detail = (e as { data?: { detail?: string } })?.data?.detail;
                  enqueueSnackbar(detail || "Could not send", { variant: "error" });
                }
              }}
            >
              {submitting ? "Sending…" : "Send list to customer"}
            </Button>
          </div>
        </Card>
      )}

      {isOwner && customerReview && pendingOptions.length > 0 && (
        <RepairOptionsTable
          title="Waiting for customer"
          options={pendingOptions}
        />
      )}

      {isCustomer && customerReview && pendingOptions.length > 0 && (
        <Card className="p-0 overflow-x-auto">
          <div className="px-4 pt-4 pb-2">
            <h3 className="font-semibold m-0">Your choices</h3>
            <p className="text-xs text-muted m-0 mt-1">
              Mark each row Do now or Do later, then confirm. If you choose Do later for every job,
              you pay only the inspection fee of ₹{booking.inspection_fee} plus GST, platform fee and
              any pickup or return fee.
            </p>
          </div>
          <table className="ui-table w-full text-sm">
            <thead className="border-b border-[var(--color-border)] opacity-70">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">#</th>
                <th scope="col" className="px-3 py-2 text-left">Job</th>
                <th scope="col" className="px-3 py-2 text-right">Labour ₹</th>
                <th scope="col" className="px-3 py-2 text-right">Parts ₹</th>
                <th scope="col" className="px-3 py-2 text-right">Total ₹</th>
                <th scope="col" className="px-3 py-2 text-left">Decision</th>
              </tr>
            </thead>
            <tbody>
              {pendingOptions.map((opt, idx) => (
                <tr key={opt.id} className="border-b border-[var(--color-border)]">
                  <td className="px-3 py-2">{idx + 1}</td>
                  <td className="px-3 py-2">{opt.display_label || repairWorkLabel(opt.work_type)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{opt.labour_amount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{opt.parts_amount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{opt.line_total}</td>
                  <td className="px-3 py-2">
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant={customerChoices[opt.id] === "approve" ? undefined : "secondary"}
                        className="text-xs"
                        onClick={() =>
                          setCustomerChoices((c) => ({ ...c, [opt.id]: "approve" }))
                        }
                      >
                        Do now
                      </Button>
                      <Button
                        type="button"
                        variant={customerChoices[opt.id] === "defer" ? undefined : "secondary"}
                        className="text-xs"
                        onClick={() =>
                          setCustomerChoices((c) => ({ ...c, [opt.id]: "defer" }))
                        }
                      >
                        Do later
                      </Button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="p-4">
            <Button
              type="button"
              disabled={deciding}
              onClick={async () => {
                const decisions = pendingOptions.map((o) => ({
                  id: o.id,
                  decision: customerChoices[o.id] || "defer",
                }));
                if (!allDeferred && !decisions.some((d) => d.decision === "approve")) {
                  enqueueSnackbar("Choose Do now or Do later for every job", { variant: "warning" });
                  return;
                }
                try {
                  await decideRepairs({ id: booking.id, decisions }).unwrap();
                  enqueueSnackbar(
                    allDeferred
                      ? "No repairs now — your inspection bill is ready"
                      : "Thanks — mechanic will start approved work",
                    { variant: "success" },
                  );
                  refetch();
                } catch (e: unknown) {
                  const detail = (e as { data?: { detail?: string } })?.data?.detail;
                  enqueueSnackbar(detail || "Could not save", { variant: "error" });
                }
              }}
            >
              {deciding ? "Saving…" : allDeferred ? "Do all later and get inspection bill" : "Confirm my repairs"}
            </Button>
          </div>
        </Card>
      )}

      {isCustomer &&
        !customerReview &&
        status === "in_service" &&
        !hasApprovedRepairs(booking) && (
        <Card className="p-4">
          <p className="text-sm m-0">
            The mechanic is preparing the inspection list. You will get a notification when it is ready
            to review here.
          </p>
        </Card>
      )}

      {isCustomer && customerReview && pendingOptions.length === 0 && (
        <Card className="p-4">
          <p className="text-sm m-0">Waiting for the mechanic to send the inspection list.</p>
        </Card>
      )}

      {decidedOptions.length > 0 && (
        <RepairOptionsTable title="Recorded decisions" options={decidedOptions} showDecision />
      )}

      {status === "in_service" && decidedOptions.some((o) => o.customer_decision === "approved") && (
        <p className="text-sm text-muted">
          Approved work is in progress. When it is done, the mechanic marks{" "}
          <strong>Repair finished</strong> on the booking, then sends the bill.
        </p>
      )}
      {booking.inspection_only && status !== "in_service" && !customerReview && (
        <p className="text-sm text-muted">
          Every repair was deferred, so only the inspection is billed. See{" "}
          <Link to={`/bookings/${booking.id}/billing`}>Billing &amp; estimate</Link>.
        </p>
      )}
      {status === "repair_finished" && (
        <p className="text-sm text-muted">
          Repairs are marked finished. The mechanic sends the final bill from{" "}
          <Link to={`/bookings/${booking.id}/billing`}>Billing & estimate</Link>.
        </p>
      )}
    </div>
  );
}

function RepairOptionsTable({
  title,
  options,
  showDecision,
}: {
  title: string;
  options: BookingRepairOption[];
  showDecision?: boolean;
}) {
  return (
    <Card className="p-0 overflow-x-auto">
      <div className="px-4 pt-4 pb-2">
        <h3 className="font-semibold m-0 text-sm">{title}</h3>
      </div>
      <table className="ui-table w-full text-sm">
        <thead className="border-b border-[var(--color-border)] opacity-70">
          <tr>
            <th scope="col" className="px-3 py-2 text-left">#</th>
            <th scope="col" className="px-3 py-2 text-left">Job</th>
            <th scope="col" className="px-3 py-2 text-right">Labour ₹</th>
            <th scope="col" className="px-3 py-2 text-right">Parts ₹</th>
            <th scope="col" className="px-3 py-2 text-right">Total ₹</th>
            {showDecision && (
              <th scope="col" className="px-3 py-2 text-left">Decision</th>
            )}
          </tr>
        </thead>
        <tbody>
          {options.map((opt, idx) => (
            <tr key={opt.id} className="border-b border-[var(--color-border)]">
              <td className="px-3 py-2">{idx + 1}</td>
              <td className="px-3 py-2">{opt.display_label || repairWorkLabel(opt.work_type)}</td>
              <td className="px-3 py-2 text-right tabular-nums">{opt.labour_amount}</td>
              <td className="px-3 py-2 text-right tabular-nums">{opt.parts_amount}</td>
              <td className="px-3 py-2 text-right tabular-nums">{opt.line_total}</td>
              {showDecision && (
                <td className="px-3 py-2 capitalize">{opt.customer_decision.replace("_", " ")}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}