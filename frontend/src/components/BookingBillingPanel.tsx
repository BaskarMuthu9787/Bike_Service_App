import LoadError from "./LoadError";
import { Link } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useConfirmUpiPaymentMutation,
  useGetBookingQuery,
  useGetMechanicMeQuery,
  usePendingUpiPaymentQuery,
} from "../app/api";
import { useAppSelector } from "../hooks/redux";
import BookingUnavailable from "./BookingUnavailable";
import { advanceLabel, canPayAdvance, owesCancellationCharge } from "../lib/cancelBooking";
import { bookingGone } from "../lib/apiError";
import StatusBadge from "./StatusBadge";
import BookingReturnPreference from "./BookingReturnPreference";
import UpiPaymentPanel from "./UpiPaymentPanel";
import FinalBillForm from "./FinalBillForm";
import FinalBillBreakdown from "./FinalBillBreakdown";
import OwnerBillEditor from "./OwnerBillEditor";
import PostPaymentReturnPlan from "./PostPaymentReturnPlan";
import BillingJourneyBanner from "./BillingJourneyBanner";
import MechanicReturnPlanSummary from "./MechanicReturnPlanSummary";
import { Button, ButtonLink, Card, LoadingState, PageHeader } from "./ui";
import {
  SERVICE_MODE_LABELS,
  STATUS_LABELS,
  type BookingStatus,
} from "../types";
import { hasApprovedRepairs, mechanicNeedsRepairProposal } from "../lib/repairApproval";
import SettleBill from "./SettleBill";
import { advanceCoversBill, payBlockReason } from "../lib/finalBill";
import BillChangeCard from "./BillChangeCard";
import RefundCard from "./RefundCard";

type Props = {
  bookingId: number;
  standalone?: boolean;
};

const PRE_PAY_STATUSES = ["waiting_approval", "completed", "payment_pending"];

export default function BookingBillingPanel({ bookingId, standalone }: Props) {
  const user = useAppSelector((s) => s.auth.user);
  const { data: booking, isLoading, error, refetch } = useGetBookingQuery(bookingId, {
    pollingInterval: 10000,
  });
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
  const { enqueueSnackbar } = useSnackbar();

  if (bookingGone(error)) return <BookingUnavailable />;
  if (error && !booking) return <LoadError onRetry={refetch} />;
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
  const showPayment =
    (isBookingOwner || user?.role === "customer") &&
    (PRE_PAY_STATUSES.includes(status) ||
      Boolean(pendingAdvance?.payment || pendingFinal?.payment) ||
      (user?.role === "customer" &&
        (canPayAdvance(booking, status) || owesCancellationCharge(booking))));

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

  return (
    <div className="space-y-4">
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

      {isBookingOwner && status !== "repair_finished" && (
        <OwnerBillEditor booking={booking} onSaved={refetch} />
      )}

      {user?.role === "customer" && (
        <PostPaymentReturnPlan booking={booking} role="customer" />
      )}
      {isBookingOwner && <PostPaymentReturnPlan booking={booking} role="mechanic" />}

      {showPayment && (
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
            {user?.role === "customer" && owesCancellationCharge(booking) && (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="final"
                amountLabel={`cancellation charge ₹${booking.amount_due}`}
                onPaid={refetch}
              />
            )}
            {user?.role === "customer" && canPayAdvance(booking, status) && (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="advance"
                amountLabel={advanceLabel(booking)}
                onPaid={refetch}
              />
            )}
            {user?.role === "customer" && PRE_PAY_STATUSES.includes(status) && !payBlocked && (advanceCoversBill(booking) ? (
              <SettleBill booking={booking} onDone={refetch} />
            ) : (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="final"
                amountLabel={`₹${booking.amount_due}`}
                onPaid={refetch}
              />
            ))}
            {user?.role === "customer" && PRE_PAY_STATUSES.includes(status) && payBlocked && (
              <p className="text-sm text-amber-800 dark:text-amber-200 w-full m-0">{payBlocked}</p>
            )}
          </div>
        </Card>
      )}

      {isBookingOwner && ["in_service", "repair_finished"].includes(status) && (
        <Card className="p-4 space-y-3">
          <h3 className="font-semibold text-sm m-0">Send the final bill</h3>
          {mechanicNeedsRepairProposal(booking) && (
            <p className="text-sm text-muted m-0">
              Complete{" "}
              <ButtonLink to={`/bookings/${booking.id}/work-approval`} className="inline text-sm">
                repair approval
              </ButtonLink>{" "}
              before sending the final estimate.
            </p>
          )}
          {status === "in_service" && hasApprovedRepairs(booking) && (
            <p className="text-sm m-0">
              Finish the approved jobs on the booking, then use <strong>Mark repair finished</strong>{" "}
              before sending this estimate.
            </p>
          )}
          {status === "repair_finished" && <FinalBillForm booking={booking} onSent={refetch} />}
        </Card>
      )}
    </div>
  );
}