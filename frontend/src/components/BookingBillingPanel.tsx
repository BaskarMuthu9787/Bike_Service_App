import { useState } from "react";
import { Link } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useConfirmUpiPaymentMutation,
  useGetBookingQuery,
  useGetMechanicMeQuery,
  usePendingUpiPaymentQuery,
  useSubmitEstimateMutation,
} from "../app/api";
import { useAppSelector } from "../hooks/redux";
import StatusBadge from "./StatusBadge";
import BookingReturnPreference from "./BookingReturnPreference";
import UpiPaymentPanel from "./UpiPaymentPanel";
import FinalBillBreakdown from "./FinalBillBreakdown";
import OwnerBillEditor from "./OwnerBillEditor";
import PostPaymentReturnPlan from "./PostPaymentReturnPlan";
import BillingJourneyBanner from "./BillingJourneyBanner";
import MechanicReturnPlanSummary from "./MechanicReturnPlanSummary";
import { Button, ButtonLink, Card, Field, LoadingState, PageHeader } from "./ui";
import {
  SERVICE_MODE_LABELS,
  STATUS_LABELS,
  type BookingStatus,
} from "../types";
import { hasApprovedRepairs, mechanicNeedsRepairProposal } from "../lib/repairApproval";
import { payBlockReason } from "../lib/finalBill";
import BillChangeCard from "./BillChangeCard";
import RefundCard from "./RefundCard";

type Props = {
  bookingId: number;
  standalone?: boolean;
};

const PRE_PAY_STATUSES = ["waiting_approval", "completed", "payment_pending"];

export default function BookingBillingPanel({ bookingId, standalone }: Props) {
  const user = useAppSelector((s) => s.auth.user);
  const { data: booking, isLoading, refetch } = useGetBookingQuery(bookingId);
  const { data: mechanicProfile } = useGetMechanicMeQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  const { data: pendingFinal } = usePendingUpiPaymentQuery(
    { booking_id: bookingId, purpose: "final" },
    { skip: !bookingId },
  );
  const { data: pendingAdvance } = usePendingUpiPaymentQuery(
    { booking_id: bookingId, purpose: "advance" },
    { skip: !bookingId },
  );
  const [confirmUpi, { isLoading: confirmingUpi }] = useConfirmUpiPaymentMutation();
  const [submitEstimate, { isLoading: estimating }] = useSubmitEstimateMutation();
  const [estLabour, setEstLabour] = useState("499");
  const [estPart, setEstPart] = useState("350");
  const [estPartName, setEstPartName] = useState("Engine oil");
  const { enqueueSnackbar } = useSnackbar();

  if (isLoading || !booking) return <LoadingState label="Loading billing" />;

  const status = booking.status as BookingStatus;
  const serviceMode =
    booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");
  const assignedMechanicId =
    booking.mechanic_detail?.id ?? (typeof booking.mechanic === "number" ? booking.mechanic : null);
  const isBookingOwner =
    user?.role === "mechanic" &&
    Boolean(mechanicProfile) &&
    assignedMechanicId === mechanicProfile?.id;

  const showReturnBeforePay =
    serviceMode === "pickup" && user?.role === "customer" && PRE_PAY_STATUSES.includes(status);
  const showBreakdown = PRE_PAY_STATUSES.includes(status) || status === "paid";
  const payBlocked = payBlockReason(booking);

  const confirmPending = async (paymentId: number, label: string) => {
    try {
      await confirmUpi({ payment_id: paymentId }).unwrap();
      enqueueSnackbar(`${label} confirmed`, { variant: "success" });
      refetch();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not confirm", { variant: "error" });
    }
  };

  const addEstimate = async () => {
    try {
      await submitEstimate({
        id: booking.id,
        items: [
          {
            item_type: "labour",
            description: "Labour charges",
            quantity: 1,
            unit_price: Number(estLabour) || 0,
          },
          {
            item_type: "part",
            description: estPartName || "Parts",
            quantity: 1,
            unit_price: Number(estPart) || 0,
          },
        ],
      }).unwrap();
      enqueueSnackbar("Estimate sent", { variant: "success" });
      refetch();
    } catch {
      enqueueSnackbar("Could not submit estimate", { variant: "error" });
    }
  };

  return (
    <div className="space-y-4 animate-fade-up">
      <PageHeader
        title={standalone ? "Billing & estimate" : "Billing"}
        subtitle={booking.booking_number}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={status} />
            {standalone && (
              <Link
                to={`/bookings/${booking.id}`}
                className="ui-btn ui-btn-secondary text-sm no-underline"
              >
                Full booking
              </Link>
            )}
            {!standalone && (
              <a
                href={`/bookings/${booking.id}/billing`}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-btn ui-btn-secondary text-sm no-underline"
              >
                Open in new tab
              </a>
            )}
          </div>
        }
      />

      <BillingJourneyBanner booking={booking} isOwner={isBookingOwner} />

      {(user?.role === "customer" || isBookingOwner) && (
        <>
          <BillChangeCard
            booking={booking}
            role={isBookingOwner ? "mechanic" : "customer"}
            onAccepted={refetch}
          />
          <RefundCard
            booking={booking}
            role={isBookingOwner ? "mechanic" : "customer"}
            onChanged={refetch}
          />
        </>
      )}

      {showReturnBeforePay && (
        <BookingReturnPreference booking={booking} onSaved={refetch} />
      )}

      {isBookingOwner && <MechanicReturnPlanSummary booking={booking} />}

      {showBreakdown && <FinalBillBreakdown booking={booking} />}

      {isBookingOwner && <OwnerBillEditor booking={booking} onSaved={refetch} />}

      {user?.role === "customer" && (
        <PostPaymentReturnPlan booking={booking} role="customer" />
      )}
      {isBookingOwner && <PostPaymentReturnPlan booking={booking} role="mechanic" />}

      {(isBookingOwner || user?.role === "customer") && (
        <Card className="p-4 space-y-3">
          <h3 className="font-semibold text-sm m-0">Payment</h3>
          {pendingAdvance?.payment && (
            <p className="text-sm m-0">
              <strong>Advance (₹{pendingAdvance.payment.amount}):</strong>{" "}
              {pendingAdvance.payment.customer_reported_at
                ? "Customer reported paid — confirm below"
                : "Awaiting customer payment"}
            </p>
          )}
          {pendingFinal?.payment && (
            <p className="text-sm m-0">
              <strong>Final (₹{pendingFinal.payment.amount}):</strong>{" "}
              {pendingFinal.payment.customer_reported_at
                ? "Customer reported paid — confirm below"
                : "Awaiting customer payment"}
            </p>
          )}
          {!pendingAdvance?.payment && !pendingFinal?.payment && PRE_PAY_STATUSES.includes(status) && (
            <p className="text-sm text-muted m-0">
              Pay the amount due shown in the breakdown above. Return type must be saved first for
              pickup jobs.
            </p>
          )}
          {isBookingOwner && pendingAdvance?.payment?.customer_reported_at && (
            <Button
              type="button"
              disabled={confirmingUpi}
              onClick={() => confirmPending(pendingAdvance.payment!.id, "Advance")}
            >
              Confirm advance UPI (₹{pendingAdvance.payment.amount})
            </Button>
          )}
          {isBookingOwner && pendingFinal?.payment?.customer_reported_at && (
            <Button
              type="button"
              disabled={confirmingUpi}
              onClick={() => confirmPending(pendingFinal.payment!.id, "Final")}
            >
              Confirm final UPI (₹{pendingFinal.payment.amount})
            </Button>
          )}

          <div className="flex flex-wrap gap-2 pt-2 border-t border-[var(--color-border)]">
            {user?.role === "customer" && status === "requested" && (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="advance"
                amountLabel="advance"
                onPaid={refetch}
              />
            )}
            {user?.role === "customer" && PRE_PAY_STATUSES.includes(status) && !payBlocked && (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="final"
                amountLabel={`₹${booking.amount_due}`}
                onPaid={refetch}
              />
            )}
            {user?.role === "customer" && PRE_PAY_STATUSES.includes(status) && payBlocked && (
              <p className="text-sm text-amber-800 dark:text-amber-200 w-full m-0">{payBlocked}</p>
            )}
          </div>
        </Card>
      )}

      <Card className="p-4 space-y-3">
        <h3 className="font-semibold text-sm m-0">Mechanic — send estimate</h3>
        {isBookingOwner && mechanicNeedsRepairProposal(booking) && (
          <p className="text-sm text-muted m-0">
            Complete{" "}
            <ButtonLink to={`/bookings/${booking.id}/work-approval`} className="inline text-sm">
              repair approval
            </ButtonLink>{" "}
            before sending the final estimate.
          </p>
        )}
        {isBookingOwner && status === "in_service" && hasApprovedRepairs(booking) && (
          <p className="text-sm m-0">
            Finish the approved jobs on the booking, then use <strong>Mark repair finished</strong>{" "}
            before sending this estimate.
          </p>
        )}
        {isBookingOwner && status === "repair_finished" && (
          <div className="grid sm:grid-cols-3 gap-3">
            <Field
              label="Labour ₹"
              type="number"
              value={estLabour}
              onChange={(e) => setEstLabour(e.target.value)}
            />
            <Field
              label="Part name"
              value={estPartName}
              onChange={(e) => setEstPartName(e.target.value)}
            />
            <Field
              label="Part ₹"
              type="number"
              value={estPart}
              onChange={(e) => setEstPart(e.target.value)}
            />
            <div className="sm:col-span-3 flex flex-wrap gap-2">
              <Button type="button" disabled={estimating} onClick={addEstimate}>
                {estimating ? "Sending…" : "Submit final estimate"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={estimating}
                onClick={async () => {
                  try {
                    await submitEstimate({ id: booking.id, items: [] }).unwrap();
                    enqueueSnackbar("Bill sent from approved repairs", { variant: "success" });
                    refetch();
                  } catch {
                    enqueueSnackbar("Could not submit estimate", { variant: "error" });
                  }
                }}
              >
                Bill from approved list only
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}