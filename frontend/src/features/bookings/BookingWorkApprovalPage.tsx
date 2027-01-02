import LoadError from "../../components/LoadError";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useCarPartsQuery,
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
import { repairWorkLabel, workTypesFor } from "../../lib/repairWorkTypes";
import CarPartsPanel from "../../components/CarPartsPanel";
import ShowroomMap from "../../components/ShowroomMap";
import { chosenQuote, partsOfJob, partStatusText, showDate } from "../../lib/carParts";
import type { Booking, BookingRepairOption } from "../../types";

type DraftLine = {
  work_type: string;
  description: string;
  labour_amount: string;
  parts_amount: string;
  /** Showroom parts in this job (car). Their price is added by the server. */
  car_part_ids: number[];
};

const emptyLine = (): DraftLine => ({
  work_type: "oil_change",
  description: "",
  labour_amount: "",
  parts_amount: "",
  car_part_ids: [],
});

/** Empty rows are not sent to the customer. */
const willSend = (l: DraftLine) =>
  Number(l.labour_amount) > 0 || Number(l.parts_amount) > 0 || l.car_part_ids.length > 0 || l.work_type === "custom";

/** Two rows are the same job when the job and the note are both the same. */
const jobKey = (l: DraftLine) => `${l.work_type}|${l.description.trim().toLowerCase()}`;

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
  /** Showrooms the car owner wants to go to. One trip brings every part from there. */
  const [selfCollect, setSelfCollect] = useState<string[]>([]);
  const [customerChoices, setCustomerChoices] = useState<Record<number, "approve" | "defer">>({});

  const isOwner =
    user?.role === "mechanic" && booking?.mechanic_detail?.user?.id === user.id;
  const isCustomer = user?.role === "customer" && booking?.customer === user.id;

  const isCar = booking?.vertical === "car";
  const { data: garage } = useCarPartsQuery(bookingId, { skip: !isOwner || !isCar });
  const sending = lines.filter(willSend);
  const repeated = [
    ...new Set(
      sending.filter((l, i) => sending.findIndex((o) => jobKey(o) === jobKey(l)) !== i).map((l) => repairWorkLabel(l.work_type)),
    ),
  ];
  const readyParts = (garage?.parts ?? []).filter((p) => p.status !== "cancelled" && chosenQuote(p));
  const showroomSum = (line: DraftLine) =>
    readyParts
      .filter((p) => line.car_part_ids.includes(p.id))
      .reduce((sum, p) => sum + Number(chosenQuote(p)!.price) * p.quantity, 0);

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
  const offered = (booking.car_parts ?? []).filter(
    (p) =>
      p.status === "asking" &&
      p.collect_by === "garage" &&
      pendingOptions.some((o) => o.id === p.repair_option && customerChoices[o.id] !== "defer"),
  );
  const allDeferred =
    pendingOptions.length > 0 && pendingOptions.every((o) => customerChoices[o.id] === "defer");

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 space-y-4">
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

      {isOwner && mechanicDraft && isCar && <ShowroomMap booking={booking} canAdd />}
      {isOwner && mechanicDraft && <CarPartsPanel booking={booking} />}

      {isOwner && mechanicDraft && (
        <Card className="p-0 overflow-x-auto">
          <div className="px-4 pt-4 pb-2">
            <h3 className="font-semibold m-0">Mechanic — inspection list</h3>
          </div>
          <table className="ui-table phone-cards w-full text-sm">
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
                    <td className="px-3 py-2 font-semibold"><span className="md:hidden">Job </span>{idx + 1}</td>
                    <td className="is-wide px-3 py-2 md:min-w-[180px]">
                      <select
                        className="ui-field"
                        aria-label={`Job ${idx + 1}`}
                        value={line.work_type}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...next[idx], work_type: e.target.value };
                          setLines(next);
                        }}
                      >
                        {workTypesFor(booking.vertical).map((w) => (
                          <option key={w.value} value={w.value}>
                            {w.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="is-wide px-3 py-2 md:min-w-[140px]">
                      <span className="mb-1 block text-xs font-semibold md:hidden">Note</span>
                      <input
                        className="ui-field"
                        aria-label={`Note for job ${idx + 1}`}
                        placeholder={line.work_type === "custom" ? "Required for other" : "Optional"}
                        value={line.description}
                        onChange={(e) => {
                          const next = [...lines];
                          next[idx] = { ...next[idx], description: e.target.value };
                          setLines(next);
                        }}
                      />
                      {readyParts
                        .filter((p) => !lines.some((l, i) => i !== idx && l.car_part_ids.includes(p.id)))
                        .map((p) => (
                          <label key={p.id} className="mt-2 flex items-start gap-2 text-xs">
                            <input
                              type="checkbox"
                              checked={line.car_part_ids.includes(p.id)}
                              onChange={(e) => {
                                const next = [...lines];
                                next[idx] = {
                                  ...line,
                                  car_part_ids: e.target.checked
                                    ? [...line.car_part_ids, p.id]
                                    : line.car_part_ids.filter((id) => id !== p.id),
                                };
                                setLines(next);
                              }}
                            />
                            <span>
                              Use {p.name}
                              {p.quantity > 1 ? ` × ${p.quantity}` : ""}, ₹{chosenQuote(p)!.price} from{" "}
                              {chosenQuote(p)!.showroom}
                            </span>
                          </label>
                        ))}
                    </td>
                    <td className="px-3 py-2 md:w-28">
                      <span className="mb-1 block text-xs font-semibold md:hidden">Labour ₹</span>
                      <input
                        aria-label={`Labour for job ${idx + 1}, in rupees`}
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
                    <td className="px-3 py-2 md:w-28">
                      <span className="mb-1 block text-xs font-semibold md:hidden">Parts ₹</span>
                      <input
                        aria-label={`Parts for job ${idx + 1}, in rupees`}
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
                    <td className="px-3 py-2 tabular-nums max-md:font-semibold md:text-right">
                      <span className="md:hidden">Total ₹</span>
                      {total.toFixed(2)}
                      {showroomSum(line) > 0 && (
                        <span className="block text-xs text-muted">+ showroom parts ₹{showroomSum(line).toFixed(2)} with GST</span>
                      )}
                    </td>
                    <td className="px-3 py-2 max-md:text-right">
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
          {repeated.length > 0 && (
            <p
              role="alert"
              className="mx-4 mb-0 mt-4 rounded-lg border border-[var(--color-amber)] bg-amber-50 p-3 text-sm dark:bg-amber-950/20"
            >
              <strong>{repeated.join(", ")}</strong> {repeated.length > 1 ? "are" : "is"} on the list more than once. Remove the extra row. If you need
              both, write a different note in each row so the customer can tell them apart.
            </p>
          )}
          <div className="flex flex-wrap gap-2 p-4">
            <Button type="button" variant="secondary" onClick={() => setLines([...lines, emptyLine()])}>
              Add another job
            </Button>
            <Button
              type="button"
              disabled={submitting}
              onClick={async () => {
                const items = lines
                  .filter(willSend)
                  .map((l) => ({
                    work_type: l.work_type,
                    description: l.description,
                    labour_amount: Number(l.labour_amount) || 0,
                    parts_amount: Number(l.parts_amount) || 0,
                    ...(isCar ? { car_part_ids: l.car_part_ids } : {}),
                  }));
                if (items.length < 1) {
                  enqueueSnackbar("Add at least one job with cost", { variant: "warning" });
                  return;
                }
                const unused = readyParts.find((p) => !lines.some((l) => l.car_part_ids.includes(p.id)));
                if (unused) {
                  enqueueSnackbar(`Tick ${unused.name} in one of the jobs, or remove it from the parts`, {
                    variant: "warning",
                  });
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
          booking={booking}
          title="Waiting for customer"
          options={pendingOptions}
        />
      )}

      {isCustomer && customerReview && pendingOptions.length > 0 && (
        <Card className="p-0 overflow-x-auto">
          <div className="px-4 pt-4 pb-2">
            <h3 className="font-semibold m-0">Your choices</h3>
            {(booking.car_parts?.length ?? 0) > 0 && (
              <p className="m-0 mt-1 text-sm">
                The Parts ₹ column is before GST. GST is added once, on the final bill.
              </p>
            )}
            <p className="text-xs text-muted m-0 mt-1">
              Mark each row Do now or Do later, then confirm. If you choose Do later for every job,
              you pay only the inspection fee of ₹{booking.inspection_fee} plus GST and
              any pickup or return fee.
            </p>
            {isCar && (
              <p className="m-0 mt-1 text-sm">
                After you confirm a repair, cancelling is not free any more: you pay for ordered parts, finished work and
                pickup trips.
              </p>
            )}
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-4 md:hidden">
            {pendingOptions.map((opt) => (
              <li key={opt.id} className="flex flex-col gap-3 rounded-lg border border-[var(--color-border)] p-3">
                <div>
                  <p className="m-0 text-base font-semibold">{opt.display_label || repairWorkLabel(opt.work_type)}</p>
                  <JobParts booking={booking} optionId={opt.id} />
                </div>
                <dl className="m-0 grid grid-cols-[1fr_auto] gap-y-0.5 text-sm">
                  <dt>Labour</dt>
                  <dd className="m-0 text-right tabular-nums">₹{opt.labour_amount}</dd>
                  <dt>Parts</dt>
                  <dd className="m-0 text-right tabular-nums">₹{opt.parts_amount}</dd>
                  <dt className="font-semibold">Total before GST</dt>
                  <dd className="m-0 text-right font-semibold tabular-nums">₹{opt.line_total}</dd>
                </dl>
                <div className="grid grid-cols-2 gap-2">
                  {(["approve", "defer"] as const).map((choice) => (
                    <Button
                      key={choice}
                      type="button"
                      variant={customerChoices[opt.id] === choice ? undefined : "secondary"}
                      aria-pressed={customerChoices[opt.id] === choice}
                      onClick={() => setCustomerChoices((c) => ({ ...c, [opt.id]: choice }))}
                    >
                      {choice === "approve" ? "Do now" : "Do later"}
                    </Button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          <table className="ui-table hidden w-full text-sm md:table">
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
                  <td className="px-3 py-2">
                    {opt.display_label || repairWorkLabel(opt.work_type)}
                    <JobParts booking={booking} optionId={opt.id} />
                  </td>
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
          {offered.length > 0 && (
            <fieldset className="m-0 border-0 border-t border-[var(--color-border)] p-4 text-sm">
              <legend className="float-left mb-2 w-full p-0 font-semibold">Who brings the part?</legend>
              <div className="clear-both flex flex-col gap-3">
                {[...new Set(offered.map((p) => p.showroom))].map((showroom) => {
                  const there = offered.filter((p) => p.showroom === showroom);
                  const fee = there.reduce((sum, p) => sum + Number(p.collect_fee), 0);
                  const price = there.reduce((sum, p) => sum + Number(p.price) * p.quantity, 0);
                  const own = selfCollect.includes(showroom);
                  const choose = (mine: boolean) =>
                    setSelfCollect((all) => (mine ? [...all.filter((s) => s !== showroom), showroom] : all.filter((s) => s !== showroom)));
                  return (
                    <div key={showroom} className="flex flex-col gap-1.5">
                      <label className="flex items-start gap-2">
                        <input type="radio" name={`who-${showroom}`} checked={!own} onChange={() => choose(false)} />
                        <span>
                          The garage collects it from {showroom}
                          {fee > 0 ? `, ₹${fee.toFixed(2)} + GST for the trip` : ", no trip cost"}
                        </span>
                      </label>
                      <label className="flex items-start gap-2">
                        <input type="radio" name={`who-${showroom}`} checked={own} onChange={() => choose(true)} />
                        <span>I collect it myself and pay ₹{price.toFixed(2)} at the showroom. It is then not on the garage's bill.</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </fieldset>
          )}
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
                  await decideRepairs({
                    id: booking.id,
                    decisions,
                    self_collect_part_ids: offered.filter((p) => selfCollect.includes(p.showroom)).map((p) => p.id),
                  }).unwrap();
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
        <RepairOptionsTable booking={booking} title="Recorded decisions" options={decidedOptions} showDecision />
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

/** The showroom parts inside one job, as the customer agrees to them. */
function JobParts({ booking, optionId }: { booking: Booking; optionId: number }) {
  const parts = partsOfJob(booking, optionId);
  if (parts.length === 0) return null;
  return (
    <ul className="m-0 mt-1 list-none space-y-0.5 p-0 text-xs text-muted">
      {parts.map((p) => (
        <li key={p.id}>
          {p.name}
          {p.quantity > 1 ? ` × ${p.quantity}` : ""}, {p.kind_label.toLowerCase()}, ₹{p.price} with GST
          {p.quantity > 1 ? " each" : ""}.{" "}
          {Number(p.collect_fee) > 0 && `Collecting it: ₹${p.collect_fee} (${p.collect_km} km). `}
          {p.collect_by === "customer" && "The car owner collects it and pays the showroom. "}
          {p.status === "asking" ? (p.ready_on ? `Comes ${showDate(p.ready_on)}.` : "In stock.") : `${partStatusText(p)}.`}
        </li>
      ))}
    </ul>
  );
}

function RepairOptionsTable({
  booking,
  title,
  options,
  showDecision,
}: {
  booking: Booking;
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
              <td className="px-3 py-2">
                {opt.display_label || repairWorkLabel(opt.work_type)}
                <JobParts booking={booking} optionId={opt.id} />
              </td>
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