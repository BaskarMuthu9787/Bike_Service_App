import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useCreateReviewMutation,
  useConfirmUpiPaymentMutation,
  usePendingUpiPaymentQuery,
  useGetBookingQuery,
  useSubmitEstimateMutation,
  useUpdateBookingStatusMutation,
  useAcceptBookingMutation,
  useRejectBookingMutation,
  useCancelBookingMutation,
  useCompleteCancelReturnMutation,
  useStartReturnTripMutation,
  useGetMechanicMeQuery,
  useGetWorkshopContextQuery,
  useGetWorkshopTeamQuery,
  useAssignBookingLegMutation,
  useRespondBookingLegMutation,
  useConfirmLegPayoutMutation,
  useSelfRunBookingLegMutation,
  useBookingPartSuggestionsQuery,
  useDrivingRouteQuery,
} from "../../app/api";
import { api } from "../../app/api";
import { useAppDispatch, useAppSelector } from "../../hooks/redux";
import StatusBadge from "../../components/StatusBadge";
import LocationMap from "../../components/LocationMap";
import {
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
  mechanicMapPoint,
} from "../../lib/maps";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  Stepper,
  SummaryGrid,
} from "../../components/ui";
import {
  DROP_MODE_LABELS,
  SERVICE_MODE_LABELS,
  STATUS_LABELS,
  type BookingStatus,
  type DropMode,
} from "../../types";
import BookingJobAttachments from "../../components/BookingJobAttachments";
import BookingReturnPreference from "../../components/BookingReturnPreference";
import BookingFieldRunner from "../../components/BookingFieldRunner";
import BookingTripShare from "../../components/BookingTripShare";
import BookingChatPanel from "../../components/BookingChatPanel";
import UpiPaymentPanel from "../../components/UpiPaymentPanel";
import ColleagueBookingRunView from "../../components/ColleagueBookingRunView";
import {
  hasApprovedRepairs,
  hasPendingRepairReview,
  mechanicNeedsRepairProposal,
} from "../../lib/repairApproval";
import { payBlockReason } from "../../lib/finalBill";
import { handoverPending } from "../../lib/handover";
import { canRebookBooking, rebookPath } from "../../lib/rebook";
import {
  canCustomerCancelBooking,
  canMechanicCancelBooking,
} from "../../lib/cancelBooking";
import BillChangeCard from "../../components/BillChangeCard";
import HandoverPanel from "../../components/HandoverPanel";
import HandoverSummary from "../../components/HandoverSummary";
import RefundCard from "../../components/RefundCard";
import FinalBillBreakdown from "../../components/FinalBillBreakdown";
import OwnerBillEditor from "../../components/OwnerBillEditor";
import PostPaymentReturnPlan from "../../components/PostPaymentReturnPlan";
import BillingJourneyBanner from "../../components/BillingJourneyBanner";
import MechanicReturnPlanSummary from "../../components/MechanicReturnPlanSummary";
import {
  buildJobDisplayTimeline,
  isDoorstepReturnBooking,
  jobTimelineIndex,
  JOB_STEP_LABELS,
  type JobTimelineStep,
} from "../../lib/jobTimeline";

const DOORSTEP_RETURN_DROP_MODES = new Set(["return_to_pickup", "return_to_custom"]);

const NEXT_DOORSTEP_RETURN: Partial<Record<BookingStatus, BookingStatus>> = {
  return_from_workshop: "return_on_the_way",
  return_on_the_way: "return_delivered",
  return_delivered: "closed",
};

const COLLEAGUE_DOORSTEP_RETURN: Partial<Record<BookingStatus, BookingStatus>> = {
  return_from_workshop: "return_on_the_way",
  return_on_the_way: "return_delivered",
};

const NEXT_FOR_MECHANIC_WORKSHOP_VISIT: Partial<Record<BookingStatus, BookingStatus>> = {
  accepted: "on_the_way",
  on_the_way: "in_service",
  vehicle_picked_up: "in_service",
  waiting_approval: "completed",
  return_on_the_way: "closed",
};

const NEXT_FOR_MECHANIC_PICKUP: Partial<Record<BookingStatus, BookingStatus>> = {
  accepted: "on_the_way",
  on_the_way: "vehicle_picked_up",
  vehicle_picked_up: "on_the_way_to_workshop",
  on_the_way_to_workshop: "in_service",
  waiting_approval: "completed",
};

const COLLEAGUE_PICKUP_NEXT: Partial<Record<BookingStatus, BookingStatus>> = {
  accepted: "on_the_way",
  on_the_way: "vehicle_picked_up",
  vehicle_picked_up: "on_the_way_to_workshop",
  on_the_way_to_workshop: "in_service",
};

const COLLEAGUE_RETURN_NEXT: Partial<Record<BookingStatus, BookingStatus>> = COLLEAGUE_DOORSTEP_RETURN;

export default function BookingDetailPage() {
  const { id } = useParams();
  const bookingId = Number(id);
  const dispatch = useAppDispatch();
  const user = useAppSelector((s) => s.auth.user);
  const { data: booking, isLoading, refetch } = useGetBookingQuery(bookingId);
  const hasPartLines = Boolean(
    booking?.estimate_items?.some((i) => i.item_type === "part"),
  );
  const { data: partSuggestions, isFetching: partsLoading } = useBookingPartSuggestionsQuery(
    bookingId,
    { skip: !bookingId || user?.role !== "customer" || !hasPartLines },
  );
  const [updateStatus, { isLoading: updating }] = useUpdateBookingStatusMutation();
  const [acceptBooking, { isLoading: accepting }] = useAcceptBookingMutation();
  const [rejectBooking, { isLoading: rejecting }] = useRejectBookingMutation();
  const [cancelBooking, { isLoading: cancelling }] = useCancelBookingMutation();
  const [completeCancelReturn, { isLoading: completingCancelReturn }] =
    useCompleteCancelReturnMutation();
  const [startReturnTrip, { isLoading: startingReturn }] = useStartReturnTripMutation();
  const { data: mechanicProfile } = useGetMechanicMeQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  const { data: workshopCtx } = useGetWorkshopContextQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  const isWorkshopColleague = workshopCtx?.workshop_role === "colleague";
  const { data: workshopTeam = [] } = useGetWorkshopTeamQuery(undefined, {
    skip: user?.role !== "mechanic" || isWorkshopColleague,
  });
  const [assignLeg, { isLoading: assigningLeg }] = useAssignBookingLegMutation();
  const [respondLeg, { isLoading: respondingLeg }] = useRespondBookingLegMutation();
  const [confirmLegPayout, { isLoading: confirmingLegPayout }] = useConfirmLegPayoutMutation();
  const [selfRunLeg, { isLoading: selfRunningLeg }] = useSelfRunBookingLegMutation();
  const [pickupRunnerId, setPickupRunnerId] = useState("");
  const [returnRunnerId, setReturnRunnerId] = useState("");
  const [acceptConfirm, setAcceptConfirm] = useState(false);
  const [rejectConfirm, setRejectConfirm] = useState(false);
  const [rejectReason, setRejectReason] = useState("Not available for this job");
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [submitEstimate, { isLoading: estimating }] = useSubmitEstimateMutation();
  const [createReview] = useCreateReviewMutation();
  const [confirmUpi, { isLoading: confirmingUpi }] = useConfirmUpiPaymentMutation();
  const { data: pendingFinal } = usePendingUpiPaymentQuery(
    { booking_id: bookingId, purpose: "final" },
    { skip: !bookingId },
  );
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
  const [liveTripShareUrl, setLiveTripShareUrl] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [submittingReview, setSubmittingReview] = useState(false);
  const [estLabour, setEstLabour] = useState("499");
  const [estPart, setEstPart] = useState("350");
  const [estPartName, setEstPartName] = useState("Engine oil");
  const { enqueueSnackbar } = useSnackbar();

  useEffect(() => {
    if (!bookingId) return;
    const proto = window.location.protocol === "https:" ? "wss" : "ws";
    const host = import.meta.env.VITE_WS_URL || `${proto}://${window.location.hostname}:8000`;
    const ws = new WebSocket(`${host}/ws/bookings/${bookingId}/`);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.status) {
          setLiveStatus(data.status);
          refetch();
        }
        if (data.trip_share_url) {
          setLiveTripShareUrl(data.trip_share_url);
          refetch();
          if (user?.role === "customer") {
            dispatch(api.util.invalidateTags(["Notification"]));
          }
        }
        if (data.status && user?.role === "customer") {
          dispatch(api.util.invalidateTags(["Notification"]));
        }
      } catch {
        /* ignore */
      }
    };
    return () => ws.close();
  }, [bookingId, refetch, dispatch, user?.role]);

  useEffect(() => {
    setLiveTripShareUrl(booking?.trip_share_url || null);
  }, [booking?.trip_share_url]);

  const status = ((liveStatus as BookingStatus) || booking?.status) as BookingStatus | undefined;
  const serviceMode =
    booking?.service_mode || (booking?.requires_pickup ? "pickup" : "workshop_visit");
  const mechanicPoint = mechanicMapPoint(booking?.mechanic_detail, serviceMode);
  const customerLat = Number(booking?.latitude);
  const customerLng = Number(booking?.longitude);
  const routeQueryArgs = useMemo(() => {
    if (!mechanicPoint || !Number.isFinite(customerLat) || !Number.isFinite(customerLng)) return null;
    if (serviceMode === "pickup") {
      return {
        from_lat: mechanicPoint.lat,
        from_lng: mechanicPoint.lng,
        to_lat: customerLat,
        to_lng: customerLng,
      };
    }
    return {
      from_lat: customerLat,
      from_lng: customerLng,
      to_lat: mechanicPoint.lat,
      to_lng: mechanicPoint.lng,
    };
  }, [mechanicPoint, serviceMode, customerLat, customerLng]);
  const {
    data: drivingRoute,
    isFetching: routeLoading,
    isError: routeError,
  } = useDrivingRouteQuery(routeQueryArgs!, { skip: !routeQueryArgs });
  const doorstepReturn = booking ? isDoorstepReturnBooking(booking) : false;

  const displayTimeline = useMemo((): JobTimelineStep[] => {
    return buildJobDisplayTimeline(serviceMode, doorstepReturn);
  }, [serviceMode, doorstepReturn]);

  const timelineIndex = useMemo(() => {
    if (!status || !booking) return -1;
    return jobTimelineIndex(status, booking, displayTimeline);
  }, [status, booking, displayTimeline]);

  if (isLoading || !booking || !status) return <LoadingState label="Loading booking" />;

  const myColleagueLeg =
    isWorkshopColleague && user?.id
      ? booking.leg_assignments?.find(
          (a) => a.assigned_user === user.id && a.status !== "cancelled",
        )
      : undefined;

  if (isWorkshopColleague) {
    if (!myColleagueLeg) {
      return (
        <EmptyState
          title="Not your run"
          description="This booking is not assigned to you. Open a job from My runs on the dashboard."
          action={<ButtonLink to="/mechanic">My runs</ButtonLink>}
        />
      );
    }
    return (
      <ColleagueBookingRunView
        booking={booking}
        assignment={myColleagueLeg}
        tripShareUrl={liveTripShareUrl ?? undefined}
        onRefetch={refetch}
        respondingLeg={respondingLeg}
        updating={updating}
        onRespondLeg={async (action) => {
          await respondLeg({ id: booking.id, action }).unwrap();
        }}
        onUpdateStatus={async (next) => {
          await updateStatus({ id: booking.id, status: next as BookingStatus }).unwrap();
        }}
      />
    );
  }

  const assignedMechanicId =
    booking.mechanic_detail?.id ??
    (typeof booking.mechanic === "number" ? booking.mechanic : null);
  const isBookingOwner =
    user?.role === "mechanic" &&
    Boolean(mechanicProfile) &&
    assignedMechanicId === mechanicProfile?.id;

  const myActiveAssignment =
    user?.id && booking.leg_assignments?.length
      ? booking.leg_assignments.find(
          (a) => a.assigned_user === user.id && (a.status === "active" || a.status === "pending"),
        )
      : undefined;

  const colleagueTaskAccepted =
    isWorkshopColleague && myActiveAssignment && myActiveAssignment.status === "active";

  let nextStatus: BookingStatus | undefined;
  if (colleagueTaskAccepted && myActiveAssignment) {
    if (myActiveAssignment.leg === "pickup_inbound") {
      nextStatus = COLLEAGUE_PICKUP_NEXT[status];
    } else if (myActiveAssignment.leg === "return_outbound") {
      nextStatus = COLLEAGUE_RETURN_NEXT[status];
    }
  } else if (isBookingOwner) {
    if (serviceMode === "pickup") {
      nextStatus =
        (doorstepReturn ? NEXT_DOORSTEP_RETURN[status] : undefined) ??
        NEXT_FOR_MECHANIC_PICKUP[status];
    } else {
      nextStatus = NEXT_FOR_MECHANIC_WORKSHOP_VISIT[status];
    }
  }

  if (booking.bill_change_pending) nextStatus = undefined;

  const payBlocked = payBlockReason(booking);
  const handoverDue = handoverPending(booking);

  const mechanicCanAccept =
    !isWorkshopColleague &&
    user?.role === "mechanic" &&
    status === "requested" &&
    mechanicProfile &&
    (!assignedMechanicId || assignedMechanicId === mechanicProfile.id);

  const customerCanOpenWorkApproval =
    user?.role === "customer" &&
    (status === "in_service" || status === "awaiting_repair_approval");

  const showRepairApprovalNav =
    status === "awaiting_repair_approval" ||
    customerCanOpenWorkApproval ||
    (user?.role === "mechanic" && !isWorkshopColleague && status === "in_service");

  const activeTeam = workshopTeam.filter((m) => m.is_active);
  const assignableTeam = activeTeam.filter((m) => m.available_for_runs !== false);
  const hasWorkshopTeam = workshopCtx?.has_workshop_team ?? activeTeam.length > 0;
  const assignableCount =
    workshopCtx?.assignable_colleagues_count ?? assignableTeam.length;
  const pickupAssignee = booking.leg_assignments?.find(
    (a) =>
      a.leg === "pickup_inbound" && (a.status === "active" || a.status === "pending"),
  );
  const returnAssignee = booking.leg_assignments?.find(
    (a) =>
      a.leg === "return_outbound" && (a.status === "active" || a.status === "pending"),
  );
  const colleagueActivePickup = pickupAssignee?.status === "active";
  const colleagueActiveReturn = returnAssignee?.status === "active";

  const workshopPathLabel = !hasWorkshopTeam
    ? "Solo workshop (Path A): you run pickup/return in Actions — no team assigned."
    : assignableCount === 0
      ? "Path C: colleagues exist but none available today — use I'll handle this run or update team availability."
      : "Path B: assign an available colleague, or Path C: I'll handle this run myself.";

  const handleAcceptJob = async () => {
    try {
      await acceptBooking(booking.id).unwrap();
      enqueueSnackbar("Job accepted", { variant: "success" });
      setAcceptConfirm(false);
      refetch();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Accept failed", { variant: "error" });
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
    <div className="grid min-w-0 max-w-full gap-6 lg:grid-cols-3 overflow-x-hidden animate-fade-up">
      <div className="lg:col-span-2 space-y-4">
        <PageHeader
          title={booking.booking_number}
          subtitle={booking.service_type.replace(/_/g, " ")}
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge status={status} />
              {showRepairApprovalNav && (
                <ButtonLink
                  to={`/bookings/${booking.id}/work-approval`}
                  variant={user?.role === "customer" && status === "awaiting_repair_approval" ? "primary" : "secondary"}
                  className="text-xs"
                >
                  Work approval
                </ButtonLink>
              )}
              <ButtonLink
                to={`/bookings/${booking.id}/billing`}
                variant="secondary"
                className="text-xs"
              >
                Billing & estimate
              </ButtonLink>
            </div>
          }
        />

        {customerCanOpenWorkApproval && (
          <Card
            className={`p-4 ${
              hasPendingRepairReview(booking)
                ? "border-[var(--color-amber)]/50 bg-amber-50/80 dark:bg-amber-950/20"
                : "border-[var(--color-leaf)]/40"
            }`}
          >
            <p className="font-semibold m-0 text-[var(--color-forest)]">
              {hasPendingRepairReview(booking)
                ? "Action needed — work approval"
                : "Work approval"}
            </p>
            <p className="text-sm mt-2 mb-3 opacity-85">
              {hasPendingRepairReview(booking)
                ? "Your mechanic sent the recommended jobs. Open work approval, choose Do now or Do later, then confirm."
                : "Open the work approval page to see the mechanic’s job list. It appears here once they send it for you to accept."}
            </p>
            <ButtonLink to={`/bookings/${booking.id}/work-approval`} className="text-sm">
              {hasPendingRepairReview(booking) ? "Open work approval" : "View work approval"}
            </ButtonLink>
          </Card>
        )}

        {isBookingOwner && mechanicNeedsRepairProposal(booking) && (
          <Card className="p-4 border-[var(--color-leaf)]/40">
            <p className="font-semibold m-0">Step 1 — Inspection list</p>
            <p className="text-sm mt-2 mb-3 opacity-80">
              Before the final bill, send repair options (oil, brakes, chain, etc.) for customer
              approval on the Repair approval page.
            </p>
            <ButtonLink to={`/bookings/${booking.id}/work-approval`} className="text-sm">
              Open repair approval
            </ButtonLink>
          </Card>
        )}

        {isBookingOwner && status === "in_service" && hasApprovedRepairs(booking) && (
          <Card className="p-4 text-sm space-y-3">
            <p className="m-0">
              Customer approved the repairs. Finish that work, then mark it finished. The bill stays
              locked until then.
            </p>
            <Button
              type="button"
              disabled={updating}
              onClick={async () => {
                try {
                  await updateStatus({ id: booking.id, status: "repair_finished" }).unwrap();
                  enqueueSnackbar("Repairs marked finished — you can send the bill", {
                    variant: "success",
                  });
                  refetch();
                } catch (e: unknown) {
                  const detail = (e as { data?: { detail?: string } })?.data?.detail;
                  enqueueSnackbar(detail || "Could not mark repairs finished", { variant: "error" });
                }
              }}
            >
              {updating ? "Saving…" : "Mark repair finished"}
            </Button>
          </Card>
        )}

        {isBookingOwner && status === "repair_finished" && (
          <Card className="p-4 text-sm">
            <p className="m-0">
              Repairs are finished. Send the{" "}
              <a href={`/bookings/${booking.id}/billing`} className="font-semibold text-[var(--color-leaf)]">
                final bill
              </a>{" "}
              for customer approval.
            </p>
          </Card>
        )}

        {user?.role === "customer" && status === "repair_finished" && (
          <Card className="p-4 text-sm">
            <p className="m-0">
              Approved repairs are finished. You will get the bill here when the mechanic sends it.
            </p>
          </Card>
        )}

        {user?.role === "customer" && canRebookBooking(status) && (
          <Card className="p-4 space-y-3">
            <p className="text-sm m-0">
              {status === "timed_out"
                ? "No mechanic accepted this request in time."
                : "The mechanic declined this request."}{" "}
              {booking.rejection_reason ? `Reason: ${booking.rejection_reason}` : ""}
            </p>
            <ButtonLink to={rebookPath(booking)}>Choose another mechanic</ButtonLink>
          </Card>
        )}

        {status === "cancelled" && (
          <Card className="p-4 text-sm">
            <p className="m-0">
              This booking was cancelled.
              {booking.cancellation_reason ? ` Reason: ${booking.cancellation_reason}` : ""}
              {booking.cancellation_fee && Number(booking.cancellation_fee) > 0
                ? ` Cancellation fee ₹${booking.cancellation_fee}.`
                : ""}
              {Number(booking.cancellation_fee) > 0 &&
              Number(booking.advance_paid) > 0 &&
              !booking.refund_requests?.length
                ? ` The advance of ₹${booking.advance_paid} was used for the cancellation charges.`
                : ""}
            </p>
          </Card>
        )}

        {booking.cancellation_return_pending && (
          <Card className="p-4 text-sm">
            <p className="m-0">
              This booking was cancelled.
              {booking.cancellation_reason ? ` Reason: ${booking.cancellation_reason}` : ""}
              {booking.cancellation_fee && Number(booking.cancellation_fee) > 0
                ? ` Cancellation fee ₹${booking.cancellation_fee}.`
                : ""}{" "}
              The vehicle is still with the workshop and must be returned before the job is closed
              as cancelled.
            </p>
          </Card>
        )}

        {(user?.role === "customer" || isBookingOwner) && (
          <>
            <RefundCard
              booking={booking}
              role={isBookingOwner ? "mechanic" : "customer"}
              onChanged={refetch}
            />
            <BillChangeCard
              booking={booking}
              role={isBookingOwner ? "mechanic" : "customer"}
              onAccepted={refetch}
            />
          </>
        )}

        {isBookingOwner && !colleagueActivePickup && !colleagueActiveReturn && (
          <HandoverPanel booking={booking} onChanged={refetch} />
        )}
        <HandoverSummary booking={booking} isCustomer={user?.role === "customer"} />

        {timelineIndex >= 0 && (
          <Card className="p-4">
            <Stepper
              steps={displayTimeline.map((s) => JOB_STEP_LABELS[s])}
              current={timelineIndex}
              compactLabel
            />
          </Card>
        )}

        {booking.media && booking.media.length > 0 && (
          <BookingJobAttachments bookingId={booking.id} media={booking.media} />
        )}

        <Card className="p-4 space-y-3 text-sm">
          <p className="text-base">{booking.issue_description}</p>
          <SummaryGrid
            items={[
              {
                label: "Service mode",
                value:
                  SERVICE_MODE_LABELS[
                    (booking.service_mode ||
                      (booking.requires_pickup ? "pickup" : "workshop_visit")) as keyof typeof SERVICE_MODE_LABELS
                  ],
              },
              {
                label: "When",
                value: booking.is_immediate
                  ? "As soon as possible"
                  : booking.scheduled_at
                    ? new Date(booking.scheduled_at).toLocaleString()
                    : "Scheduled",
              },
              {
                label: "Location",
                value: `${booking.address_line}, ${booking.city} ${booking.pincode}`.trim(),
              },
              {
                label: booking.vertical === "car" ? "Car" : "Bike",
                value: booking.car_detail
                  ? `${booking.car_detail.brand} ${booking.car_detail.model} (${booking.car_detail.registration_number})`
                  : booking.bike_detail
                    ? `${booking.bike_detail.brand} ${booking.bike_detail.model} (${booking.bike_detail.registration_number})`
                    : "—",
              },
              ...(booking.vertical === "car" && booking.estimated_days
                ? [{ label: "Est. turnaround", value: `${booking.estimated_days} day(s)` }]
                : []),
              { label: "Total", value: `₹${booking.total_amount}` },
              { label: "Due", value: `₹${booking.amount_due}` },
              { label: "Advance paid", value: `₹${booking.advance_paid}` },
            ]}
          />
        </Card>

        {serviceMode === "pickup" &&
          user?.role === "customer" &&
          ["waiting_approval", "completed", "payment_pending"].includes(status) && (
            <BookingReturnPreference booking={booking} onSaved={refetch} />
          )}

        <BillingJourneyBanner booking={booking} isOwner={isBookingOwner} />

        {["waiting_approval", "completed", "payment_pending", "paid"].includes(status) && (
          <FinalBillBreakdown booking={booking} />
        )}

        {isBookingOwner && <MechanicReturnPlanSummary booking={booking} />}

        {isBookingOwner && <OwnerBillEditor booking={booking} onSaved={refetch} />}

        {(user?.role === "customer" || isBookingOwner) && (
          <PostPaymentReturnPlan
            booking={booking}
            role={user?.role === "customer" ? "customer" : "mechanic"}
          />
        )}

        {serviceMode === "pickup" && user?.role === "customer" && booking.field_runner && (
          <BookingFieldRunner
            runner={booking.field_runner}
            bookingStatus={status}
            tripShareUrl={liveTripShareUrl || booking.trip_share_url}
          />
        )}

        {serviceMode === "pickup" &&
          (user?.role === "customer" || user?.role === "mechanic") && (
            <BookingTripShare
              booking={booking}
              role={user!.role as "customer" | "mechanic"}
              tripShareUrl={liveTripShareUrl}
              fieldRunnerName={booking.field_runner?.name}
              onShared={refetch}
            />
          )}

        {serviceMode === "pickup" &&
          user?.role === "customer" &&
          ["waiting_approval", "completed", "payment_pending"].includes(status) &&
          !booking.drop_mode && (
            <Card className="p-3 text-sm border-amber-500/40 bg-amber-500/10">
              Choose return delivery above before paying — the mechanic will follow that plan after
              payment.
            </Card>
          )}

        {serviceMode === "pickup" &&
          user?.role === "mechanic" &&
          booking.drop_mode &&
          ["paid", "return_from_workshop", "return_on_the_way", "return_delivered"].includes(
            status,
          ) &&
          booking.drop_mode !== "workshop_pickup" && (
            <Card className="p-4 space-y-2 text-sm">
              <h3 className="font-semibold">Return delivery</h3>
              <p>
                {booking.drop_mode === "return_to_pickup"
                  ? `Drop at pickup address: ${booking.address_line}, ${booking.city}`
                  : `Drop at: ${booking.drop_address_line || "—"}, ${booking.drop_city || booking.city}`}
              </p>
              {booking.drop_mode === "return_to_custom" && (
                <>
                  <p>
                    Contact: {booking.drop_contact_name || "—"} · {booking.drop_contact_phone || "—"}
                  </p>
                  {booking.drop_latitude != null && booking.drop_longitude != null && (
                    <a
                      href={googleMapsSearchUrl(
                        Number(booking.drop_latitude),
                        Number(booking.drop_longitude),
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs font-semibold text-[var(--color-leaf)]"
                    >
                      Open drop location in maps →
                    </a>
                  )}
                </>
              )}
              {booking.return_trip_started_at && (
                <p className="text-xs text-muted">
                  Started {new Date(booking.return_trip_started_at).toLocaleString()}
                </p>
              )}
            </Card>
          )}

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--color-border)]">
            <div>
              <p className="text-sm font-medium">
                {serviceMode === "pickup" && status === "on_the_way"
                  ? "Route to you"
                  : serviceMode === "pickup" && status === "on_the_way_to_workshop"
                    ? "Route to workshop"
                    : serviceMode === "pickup"
                      ? "Pickup route"
                      : "Route to workshop"}
              </p>
              {routeLoading && <p className="text-xs text-muted">Loading route…</p>}
              {!routeLoading && drivingRoute?.found && drivingRoute.distance_km != null && (
                <p className="text-xs font-semibold text-[var(--color-forest)]">
                  ~{drivingRoute.distance_km} km by road
                  {drivingRoute.duration_min != null ? ` · ~${drivingRoute.duration_min} min` : ""}
                  <span className="font-normal text-muted"> · no live traffic</span>
                </p>
              )}
              {!routeLoading && mechanicPoint && (routeError || (drivingRoute && !drivingRoute.found)) && (
                <p className="text-xs text-muted">Road route unavailable — pins still shown</p>
              )}
              {!mechanicPoint && (
                <p className="text-xs text-muted">Mechanic location not available yet</p>
              )}
            </div>
            {mechanicPoint && (
              <div className="flex flex-wrap gap-2">
                <a
                  href={googleMapsSearchUrl(mechanicPoint.lat, mechanicPoint.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn ui-btn-secondary text-xs no-underline"
                >
                  Open in maps
                </a>
                <a
                  href={googleMapsDirectionsUrl(
                    routeQueryArgs?.from_lat ?? customerLat,
                    routeQueryArgs?.from_lng ?? customerLng,
                    routeQueryArgs?.to_lat ?? mechanicPoint.lat,
                    routeQueryArgs?.to_lng ?? mechanicPoint.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="ui-btn ui-btn-primary text-xs no-underline"
                >
                  Directions (traffic)
                </a>
              </div>
            )}
          </div>
          <div className="aspect-[16/10] min-h-[220px]">
            <LocationMap
              lat={customerLat}
              lng={customerLng}
              height="100%"
              centerLabel="Customer location"
              fitRoute={Boolean(drivingRoute?.found && drivingRoute.positions?.length)}
              routePositions={
                drivingRoute?.found ? (drivingRoute.positions as [number, number][]) : undefined
              }
              markers={
                mechanicPoint
                  ? [
                      {
                        lat: mechanicPoint.lat,
                        lng: mechanicPoint.lng,
                        label:
                          serviceMode === "workshop_visit"
                            ? `${booking.mechanic_detail?.user.full_name || "Mechanic"} workshop`
                            : booking.mechanic_detail?.user.full_name || "Mechanic",
                      },
                    ]
                  : undefined
              }
            />
          </div>
        </Card>

        {booking.estimate_items &&
          booking.estimate_items.length > 0 &&
          !["waiting_approval", "completed", "payment_pending", "paid"].includes(status) && (
          <Card className="p-4">
            <h3 className="font-semibold mb-2">Estimate</h3>
            {user?.role === "mechanic" && hasPartLines && (
              <p className="text-xs opacity-60 mb-2">
                Customer can compare nearby spare-part shops in the app.
              </p>
            )}
            <ul className="text-sm space-y-1">
              {booking.estimate_items.map((i) => (
                <li key={i.id} className="flex justify-between gap-2">
                  <span>
                    <span className="capitalize opacity-50 text-xs">{i.item_type}</span>{" "}
                    {i.description} × {i.quantity}
                  </span>
                  <span>₹{i.total_price}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {user?.role === "customer" && hasPartLines && (
          <Card className="p-4 space-y-3 border-[var(--color-leaf)]/30">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-semibold">Buy parts nearby</h3>
                <p className="text-sm opacity-65 mt-1">
                  Compare shop prices near this service location (optional — does not affect payment).
                </p>
              </div>
              <ButtonLink to={`/parts?booking=${booking.id}`} variant="secondary" className="text-sm">
                Open search
              </ButtonLink>
            </div>
            {partsLoading && <LoadingState label="Loading shop offers" />}
            {!partsLoading && partSuggestions?.lines && partSuggestions.lines.length > 0 && (
              <ul className="space-y-4">
                {partSuggestions.lines.map((line) => (
                  <li key={line.description} className="rounded-lg border border-[var(--color-border)] p-3">
                    <p className="font-semibold text-sm">{line.description}</p>
                    <p className="text-xs mt-1 opacity-60">
                      Mechanic estimate: ₹{line.mechanic_quoted_price ?? "—"}
                      {line.lowest_shop_price && (
                        <> · Lowest nearby shop: ₹{line.lowest_shop_price}</>
                      )}
                    </p>
                    {line.offers.length > 0 ? (
                      <ul className="mt-2 space-y-2 text-sm">
                        {line.offers.slice(0, 3).map((o) => (
                          <li
                            key={`${o.shop_id}-${o.product_id}`}
                            className="flex justify-between gap-2 opacity-85"
                          >
                            <span>
                              {o.shop_name} · {o.distance_km} km
                            </span>
                            <span className="font-semibold">₹{o.price}</span>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-xs mt-2 opacity-55">No matching stock nearby yet.</p>
                    )}
                    <Link
                      to={`/parts?booking=${booking.id}&q=${encodeURIComponent(line.description)}`}
                      className="inline-block mt-2 text-xs font-semibold text-[var(--color-leaf)] no-underline"
                    >
                      See all offers →
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}

        {serviceMode === "pickup" && (isBookingOwner || myActiveAssignment) && (
          <Card className="p-4 space-y-3">
            <h3 className="font-semibold">Workshop runs</h3>
            {isWorkshopColleague && myActiveAssignment?.status === "pending" && (
              <div className="flex flex-wrap gap-2 items-center">
                <p className="text-sm m-0 flex-1 min-w-[200px]">
                  <strong>Leg request:</strong> {myActiveAssignment.leg_label}. Accept to start your
                  run; your task closes when you complete the handoff (not when the customer booking
                  closes).
                </p>
                <Button
                  type="button"
                  disabled={respondingLeg}
                  onClick={async () => {
                    try {
                      await respondLeg({ id: booking.id, action: "accept" }).unwrap();
                      enqueueSnackbar("Task accepted — you can mark status steps", { variant: "success" });
                      refetch();
                    } catch (e: unknown) {
                      const detail = (e as { data?: { detail?: string } })?.data?.detail;
                      enqueueSnackbar(detail || "Could not accept", { variant: "error" });
                    }
                  }}
                >
                  {respondingLeg ? "…" : "Accept task"}
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={respondingLeg}
                  onClick={async () => {
                    try {
                      await respondLeg({ id: booking.id, action: "decline" }).unwrap();
                      enqueueSnackbar("Declined — owner can assign another runner", { variant: "info" });
                      refetch();
                    } catch (e: unknown) {
                      const detail = (e as { data?: { detail?: string } })?.data?.detail;
                      enqueueSnackbar(detail || "Could not decline", { variant: "error" });
                    }
                  }}
                >
                  Decline
                </Button>
              </div>
            )}
            {colleagueTaskAccepted && myActiveAssignment && (
              <p className="text-sm m-0">
                Your run: <strong>{myActiveAssignment.leg_label}</strong> (active). Complete the
                status steps below — your task marks <strong>completed</strong> at handoff; the owner
                continues service and billing on the booking.
              </p>
            )}
            {isBookingOwner && (
              <>
                <p className="text-xs text-muted m-0">{workshopPathLabel}</p>
                {colleagueActivePickup && (
                  <p className="text-xs m-0 text-amber-800 bg-amber-50 dark:bg-amber-950/30 rounded px-2 py-1">
                    Colleague is running pickup — use Actions only after they finish or cancel via
                    &quot;I&apos;ll handle pickup myself&quot; (cancels their assignment).
                  </p>
                )}
                <p className="text-xs text-muted m-0">
                  Workshop service and customer payments stay with you. Colleague payout only when a
                  colleague completes a leg.
                </p>
                {["accepted", "on_the_way", "vehicle_picked_up", "on_the_way_to_workshop"].includes(
                  status,
                ) && (
                  <div className="space-y-2">
                    {hasWorkshopTeam && (
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={selfRunningLeg}
                      onClick={async () => {
                        try {
                          await selfRunLeg({ id: booking.id, leg: "pickup_inbound" }).unwrap();
                          enqueueSnackbar(
                            "You are running pickup — use Actions to mark field steps",
                            { variant: "success" },
                          );
                          refetch();
                        } catch (e: unknown) {
                          const detail = (e as { data?: { detail?: string } })?.data?.detail;
                          enqueueSnackbar(detail || "Could not switch to self-run", {
                            variant: "error",
                          });
                        }
                      }}
                    >
                      {selfRunningLeg ? "…" : "I'll handle pickup myself"}
                    </Button>
                    )}
                    {hasWorkshopTeam && assignableTeam.length > 0 && !colleagueActivePickup && (
                  <div className="flex flex-wrap gap-2 items-end">
                    <label className="text-sm flex flex-col gap-1 flex-1 min-w-[140px]">
                      Pickup runner
                      <select
                        className="ui-field"
                        value={pickupRunnerId}
                        onChange={(e) => setPickupRunnerId(e.target.value)}
                      >
                        <option value="">Select colleague</option>
                        {assignableTeam.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.display_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={!pickupRunnerId || assigningLeg}
                      onClick={async () => {
                        try {
                          await assignLeg({
                            id: booking.id,
                            leg: "pickup_inbound",
                            member_id: Number(pickupRunnerId),
                          }).unwrap();
                          enqueueSnackbar("Pickup leg request sent — colleague must accept", {
                            variant: "success",
                          });
                          refetch();
                        } catch (e: unknown) {
                          const detail = (e as { data?: { detail?: string } })?.data?.detail;
                          enqueueSnackbar(detail || "Could not assign", { variant: "error" });
                        }
                      }}
                    >
                      {assigningLeg ? "…" : "Assign pickup"}
                    </Button>
                  </div>
                    )}
                  </div>
                )}
                {pickupAssignee && (
                  <p className="text-xs m-0">
                    Pickup: <strong>{pickupAssignee.assigned_user_name}</strong> (
                    {pickupAssignee.status === "pending" ? "awaiting accept" : pickupAssignee.status})
                  </p>
                )}
                {colleagueActiveReturn && (
                  <p className="text-xs m-0 text-amber-800 bg-amber-50 dark:bg-amber-950/30 rounded px-2 py-1">
                    Colleague is running return delivery — or cancel with &quot;I&apos;ll handle return
                    myself&quot;.
                  </p>
                )}
                {["paid", "return_from_workshop", "return_on_the_way", "return_delivered"].includes(
                  status,
                ) &&
                  booking.drop_mode &&
                  booking.drop_mode !== "workshop_pickup" && (
                    <div className="space-y-2 pt-2 border-t border-[var(--color-border)]">
                      {hasWorkshopTeam && (
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={selfRunningLeg}
                        onClick={async () => {
                          try {
                            await selfRunLeg({ id: booking.id, leg: "return_outbound" }).unwrap();
                            enqueueSnackbar(
                              "You are running return — use Actions for delivery steps",
                              { variant: "success" },
                            );
                            refetch();
                          } catch (e: unknown) {
                            const detail = (e as { data?: { detail?: string } })?.data?.detail;
                            enqueueSnackbar(detail || "Could not switch to self-run", {
                              variant: "error",
                            });
                          }
                        }}
                      >
                        {selfRunningLeg ? "…" : "I'll handle return myself"}
                      </Button>
                      )}
                    {hasWorkshopTeam && assignableTeam.length > 0 && !colleagueActiveReturn && (
                    <div className="flex flex-wrap gap-2 items-end">
                      <label className="text-sm flex flex-col gap-1 flex-1 min-w-[140px]">
                        Return runner
                        <select
                          className="ui-field"
                          value={returnRunnerId}
                          onChange={(e) => setReturnRunnerId(e.target.value)}
                        >
                          <option value="">Select colleague</option>
                          {assignableTeam.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.display_name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!returnRunnerId || assigningLeg}
                        onClick={async () => {
                          try {
                            await assignLeg({
                              id: booking.id,
                              leg: "return_outbound",
                              member_id: Number(returnRunnerId),
                            }).unwrap();
                            enqueueSnackbar("Return leg request sent — colleague must accept", {
                              variant: "success",
                            });
                            refetch();
                          } catch (e: unknown) {
                            const detail = (e as { data?: { detail?: string } })?.data?.detail;
                            enqueueSnackbar(detail || "Could not assign", { variant: "error" });
                          }
                        }}
                      >
                        {assigningLeg ? "…" : "Assign return"}
                      </Button>
                    </div>
                    )}
                    </div>
                  )}
                {returnAssignee && (
                  <p className="text-xs m-0">
                    Return: <strong>{returnAssignee.assigned_user_name}</strong> (
                    {returnAssignee.status === "pending" ? "awaiting accept" : returnAssignee.status})
                  </p>
                )}
                {booking.leg_assignments
                  ?.filter((a) => a.status === "completed")
                  .map((a) => (
                    <div
                      key={a.id}
                      className="text-sm pt-2 mt-2 border-t border-[var(--color-border)] flex flex-wrap gap-2 items-center justify-between"
                    >
                      <span>
                        <strong>{a.assigned_user_name}</strong> — {a.leg_label} done · owe ₹
                        {a.payout_amount ?? "0"}
                      </span>
                      {a.payout_paid_at ? (
                        <span className="text-xs text-[var(--color-forest)] font-semibold">
                          Paid {new Date(a.payout_paid_at).toLocaleDateString("en-IN")}
                        </span>
                      ) : (
                        <Button
                          type="button"
                          variant="secondary"
                          disabled={confirmingLegPayout}
                          onClick={async () => {
                            try {
                              await confirmLegPayout({
                                id: booking.id,
                                assignment_id: a.id,
                              }).unwrap();
                              enqueueSnackbar(`Marked ₹${a.payout_amount} paid to colleague`, {
                                variant: "success",
                              });
                              refetch();
                            } catch (e: unknown) {
                              const detail = (e as { data?: { detail?: string } })?.data?.detail;
                              enqueueSnackbar(detail || "Could not confirm payout", { variant: "error" });
                            }
                          }}
                        >
                          {confirmingLegPayout ? "…" : "Mark paid to colleague"}
                        </Button>
                      )}
                    </div>
                  ))}
              </>
            )}
          </Card>
        )}

        <Card className="p-4 space-y-3">
          <h3 className="font-semibold">Actions</h3>
          <div className="flex flex-wrap gap-2">
            {user?.role === "customer" &&
              ["payment_pending", "completed", "waiting_approval"].includes(status) &&
              !payBlocked && (
                <UpiPaymentPanel
                  bookingId={booking.id}
                  purpose="final"
                  amountLabel={`₹${booking.amount_due}`}
                  onPaid={refetch}
                />
              )}
            {user?.role === "customer" &&
              ["payment_pending", "completed", "waiting_approval"].includes(status) &&
              payBlocked && (
                <p className="text-sm text-amber-800 dark:text-amber-200 w-full">{payBlocked}</p>
              )}
            {user?.role === "customer" && status === "requested" && (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="advance"
                amountLabel="advance"
                onPaid={refetch}
              />
            )}
            {((user?.role === "customer" && canCustomerCancelBooking(status)) ||
              (isBookingOwner && canMechanicCancelBooking(status))) &&
              !booking.cancellation_return_pending && (
                <>
                  {cancelConfirm ? (
                    <>
                      <input
                        className="ui-field text-sm"
                        value={cancelReason}
                        onChange={(e) => setCancelReason(e.target.value)}
                        placeholder="Cancel reason"
                      />
                      <Button
                        type="button"
                        disabled={cancelling}
                        onClick={async () => {
                          try {
                            await cancelBooking({ id: booking.id, reason: cancelReason }).unwrap();
                            enqueueSnackbar("Booking cancelled", { variant: "success" });
                            setCancelConfirm(false);
                            refetch();
                          } catch (e: unknown) {
                            const detail = (e as { data?: { detail?: string } })?.data?.detail;
                            enqueueSnackbar(detail || "Cancel failed", { variant: "error" });
                          }
                        }}
                      >
                        {cancelling ? "Cancelling…" : "Confirm cancel"}
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => setCancelConfirm(false)}
                      >
                        Keep booking
                      </Button>
                    </>
                  ) : (
                    <Button type="button" variant="secondary" onClick={() => setCancelConfirm(true)}>
                      Cancel booking
                    </Button>
                  )}
                </>
              )}
            {isBookingOwner &&
              booking.cancellation_return_pending &&
              !doorstepReturn && (
                <Button
                  type="button"
                  disabled={completingCancelReturn}
                  onClick={async () => {
                    try {
                      await completeCancelReturn(booking.id).unwrap();
                      enqueueSnackbar("Vehicle returned — booking cancelled", {
                        variant: "success",
                      });
                      refetch();
                    } catch (e: unknown) {
                      const detail = (e as { data?: { detail?: string } })?.data?.detail;
                      enqueueSnackbar(detail || "Could not complete return", { variant: "error" });
                    }
                  }}
                >
                  {completingCancelReturn ? "Saving…" : "Vehicle handed back"}
                </Button>
              )}
            {mechanicCanAccept && (
              <>
                {acceptConfirm ? (
                  <>
                    <Button type="button" disabled={accepting} onClick={handleAcceptJob}>
                      {accepting ? "Accepting…" : "Confirm accept"}
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setAcceptConfirm(false)}>
                      Cancel
                    </Button>
                  </>
                ) : rejectConfirm ? (
                  <>
                    <input
                      className="ui-field text-sm"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                      placeholder="Reject reason"
                    />
                    <Button
                      type="button"
                      disabled={rejecting}
                      onClick={async () => {
                        try {
                          await rejectBooking({ id: booking.id, reason: rejectReason }).unwrap();
                          enqueueSnackbar("Request rejected", { variant: "success" });
                          setRejectConfirm(false);
                          refetch();
                        } catch (e: unknown) {
                          const detail = (e as { data?: { detail?: string } })?.data?.detail;
                          enqueueSnackbar(detail || "Reject failed", { variant: "error" });
                        }
                      }}
                    >
                      {rejecting ? "Rejecting…" : "Confirm reject"}
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setRejectConfirm(false)}>
                      Cancel
                    </Button>
                  </>
                ) : (
                  <>
                    <Button type="button" onClick={() => setAcceptConfirm(true)}>
                      Accept job
                    </Button>
                    <Button type="button" variant="secondary" onClick={() => setRejectConfirm(true)}>
                      Reject job
                    </Button>
                  </>
                )}
              </>
            )}
            {isBookingOwner &&
              pendingFinal?.payment?.customer_reported_at &&
              pendingFinal.payment.status === "pending" && (
                <Button
                  type="button"
                  disabled={confirmingUpi}
                  onClick={async () => {
                    try {
                      await confirmUpi({ payment_id: pendingFinal.payment!.id }).unwrap();
                      enqueueSnackbar("Payment confirmed", { variant: "success" });
                      refetch();
                    } catch (e: unknown) {
                      const detail = (e as { data?: { detail?: string } })?.data?.detail;
                      enqueueSnackbar(detail || "Could not confirm", { variant: "error" });
                    }
                  }}
                >
                  {confirmingUpi
                    ? "Confirming…"
                    : `Confirm UPI received (₹${pendingFinal.payment.amount})`}
                </Button>
              )}
            {isBookingOwner &&
              serviceMode === "pickup" &&
              status === "paid" &&
              (booking.drop_mode === "return_to_pickup" || booking.drop_mode === "return_to_custom") && (
                <Button
                  type="button"
                  disabled={startingReturn}
                  onClick={async () => {
                    try {
                      await startReturnTrip(booking.id).unwrap();
                      enqueueSnackbar("Return started — assign a colleague to collect from workshop", {
                        variant: "success",
                      });
                      enqueueSnackbar(
                        "Runner flow: collect at workshop → on the way to customer → handover → close",
                        { variant: "info" },
                      );
                      refetch();
                    } catch (e: unknown) {
                      const detail = (e as { data?: { detail?: string } })?.data?.detail;
                      enqueueSnackbar(detail || "Could not start return", { variant: "error" });
                    }
                  }}
                >
                  {startingReturn ? "Starting…" : "Start return delivery"}
                </Button>
              )}
            {isBookingOwner &&
              status === "paid" &&
              (serviceMode !== "pickup" ||
                !booking.drop_mode ||
                booking.drop_mode === "workshop_pickup") && (
                <Button
                  type="button"
                  disabled={updating}
                  onClick={async () => {
                    try {
                      await updateStatus({ id: booking.id, status: "closed" }).unwrap();
                      refetch();
                      enqueueSnackbar("Booking closed", { variant: "success" });
                    } catch {
                      enqueueSnackbar("Could not close booking", { variant: "error" });
                    }
                  }}
                >
                  {updating ? "Closing…" : "Mark closed"}
                </Button>
              )}
            {user?.role === "mechanic" && nextStatus && !handoverDue && (isBookingOwner || colleagueTaskAccepted) && (
              <Button
                type="button"
                disabled={updating}
                onClick={async () => {
                  try {
                    await updateStatus({ id: booking.id, status: nextStatus }).unwrap();
                    refetch();
                    enqueueSnackbar(`Marked ${STATUS_LABELS[nextStatus]}`, { variant: "success" });
                    if (serviceMode === "pickup" && nextStatus === "on_the_way") {
                      enqueueSnackbar("Use Share trip so the customer can track you in Google Maps", {
                        variant: "info",
                      });
                    }
                    if (serviceMode === "pickup" && nextStatus === "return_on_the_way") {
                      enqueueSnackbar("Share trip when driving to the customer so they can track you", {
                        variant: "info",
                      });
                    }
                    if (serviceMode === "pickup" && nextStatus === "return_delivered") {
                      enqueueSnackbar("Mark this only after the customer receives the bike", {
                        variant: "info",
                      });
                    }
                    if (serviceMode === "pickup" && nextStatus === "on_the_way_to_workshop") {
                      enqueueSnackbar("Bike collected — mark this when you leave for the workshop", {
                        variant: "info",
                      });
                    }
                    if (serviceMode === "pickup" && nextStatus === "in_service") {
                      enqueueSnackbar("Mark this only after the bike reaches the workshop", {
                        variant: "info",
                      });
                    }
                  } catch {
                    enqueueSnackbar("Invalid transition", { variant: "error" });
                  }
                }}
              >
                {updating ? "Updating…" : `Mark ${STATUS_LABELS[nextStatus]}`}
              </Button>
            )}
          </div>

          {isBookingOwner && status === "repair_finished" && (
              <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--color-border)]">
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
                      } catch (e: unknown) {
                        const detail = (e as { data?: { detail?: string } })?.data?.detail;
                        enqueueSnackbar(detail || "Could not submit estimate", { variant: "error" });
                      }
                    }}
                  >
                    Bill from approved list only
                  </Button>
                </div>
              </div>
            )}
        </Card>

        {user?.role === "customer" && ["paid", "closed", "completed"].includes(status) && (
          <Card className="p-4 space-y-3">
            <h3 className="font-semibold">Rate & review</h3>
            {reviewSubmitted ? (
              <p className="text-sm opacity-70">
                Thanks — you rated {rating}★
                {reviewComment.trim() ? `: “${reviewComment.trim()}”` : ""}.
              </p>
            ) : (
              <>
                <div>
                  <p className="text-sm opacity-70 mb-2">Your rating</p>
                  <div className="flex gap-1" role="group" aria-label="Star rating">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => setRating(star)}
                        className="text-2xl leading-none bg-transparent border-0 p-1 cursor-pointer"
                        aria-label={`${star} star${star > 1 ? "s" : ""}`}
                        aria-pressed={rating === star}
                      >
                        <span className={star <= rating ? "text-[var(--color-amber)]" : "opacity-25"}>
                          ★
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
                <label htmlFor="review-comment" className="text-sm opacity-70 block mb-1">
                  Your review
                </label>
                <textarea
                  id="review-comment"
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="Share your experience…"
                  className="ui-field min-h-[80px]"
                />
                <Button
                  type="button"
                  disabled={submittingReview}
                  onClick={async () => {
                    if (!reviewComment.trim()) {
                      enqueueSnackbar("Please write a short review", { variant: "warning" });
                      return;
                    }
                    setSubmittingReview(true);
                    try {
                      await createReview({
                        booking: booking.id,
                        rating,
                        comment: reviewComment.trim(),
                      }).unwrap();
                      setReviewSubmitted(true);
                      enqueueSnackbar("Thanks for the review", { variant: "success" });
                    } catch {
                      enqueueSnackbar("Could not submit review", { variant: "error" });
                    } finally {
                      setSubmittingReview(false);
                    }
                  }}
                >
                  {submittingReview ? "Submitting…" : "Submit review"}
                </Button>
              </>
            )}
          </Card>
        )}
      </div>

      <aside className="ui-card p-4 flex flex-col min-h-[360px] lg:sticky lg:top-24 lg:max-h-[calc(100vh-7rem)] lg:h-[520px]">
        <BookingChatPanel bookingId={bookingId} />
      </aside>
    </div>
  );
}
