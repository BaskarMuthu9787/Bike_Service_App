import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useSnackbar } from "notistack";
import {
  useCreateReviewMutation,
  useConfirmUpiPaymentMutation,
  usePendingUpiPaymentQuery,
  useGetBookingQuery,
  useGetChatQuery,
  useSendChatMutation,
  useSubmitEstimateMutation,
  useUpdateBookingStatusMutation,
  useAcceptBookingMutation,
  useGetMechanicMeQuery,
  useBookingPartSuggestionsQuery,
  useDrivingRouteQuery,
} from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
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
  Field,
  LoadingState,
  PageHeader,
  Stepper,
  SummaryGrid,
} from "../../components/ui";
import { SERVICE_MODE_LABELS, STATUS_LABELS, type BookingStatus } from "../../types";
import UpiPaymentPanel from "../../components/UpiPaymentPanel";

const TIMELINE: BookingStatus[] = [
  "requested",
  "accepted",
  "on_the_way",
  "vehicle_picked_up",
  "in_service",
  "waiting_approval",
  "completed",
  "payment_pending",
  "paid",
  "closed",
];

const NEXT_FOR_MECHANIC: Partial<Record<BookingStatus, BookingStatus>> = {
  accepted: "on_the_way",
  on_the_way: "vehicle_picked_up",
  vehicle_picked_up: "in_service",
  in_service: "completed",
  waiting_approval: "completed",
};

export default function BookingDetailPage() {
  const { id } = useParams();
  const bookingId = Number(id);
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
  const { data: mechanicProfile } = useGetMechanicMeQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  const [acceptConfirm, setAcceptConfirm] = useState(false);
  const [submitEstimate, { isLoading: estimating }] = useSubmitEstimateMutation();
  const [createReview] = useCreateReviewMutation();
  const [confirmUpi, { isLoading: confirmingUpi }] = useConfirmUpiPaymentMutation();
  const { data: pendingFinal } = usePendingUpiPaymentQuery(
    { booking_id: bookingId, purpose: "final" },
    { skip: !bookingId },
  );
  const { data: chat = [], refetch: refetchChat } = useGetChatQuery(bookingId);
  const [sendChat] = useSendChatMutation();
  const [message, setMessage] = useState("");
  const [liveStatus, setLiveStatus] = useState<string | null>(null);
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
      } catch {
        /* ignore */
      }
    };
    return () => ws.close();
  }, [bookingId, refetch]);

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
  const timelineIndex = useMemo(() => {
    if (!status) return -1;
    if (["rejected", "cancelled"].includes(status)) return -1;
    return TIMELINE.indexOf(status);
  }, [status]);

  if (isLoading || !booking || !status) return <LoadingState label="Loading booking" />;

  const nextStatus = user?.role === "mechanic" ? NEXT_FOR_MECHANIC[status] : undefined;

  const assignedMechanicId =
    booking.mechanic_detail?.id ??
    (typeof booking.mechanic === "number" ? booking.mechanic : null);
  const mechanicCanAccept =
    user?.role === "mechanic" &&
    status === "requested" &&
    mechanicProfile &&
    (!assignedMechanicId || assignedMechanicId === mechanicProfile.id);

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
    <div className="grid lg:grid-cols-3 gap-6 animate-fade-up">
      <div className="lg:col-span-2 space-y-4">
        <PageHeader
          title={booking.booking_number}
          subtitle={booking.service_type.replace(/_/g, " ")}
          actions={<StatusBadge status={status} />}
        />

        {timelineIndex >= 0 && (
          <Card className="p-4">
            <Stepper
              steps={TIMELINE.map((s) => STATUS_LABELS[s])}
              current={timelineIndex}
              compactLabel
            />
          </Card>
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
                label: "Bike",
                value: booking.bike_detail
                  ? `${booking.bike_detail.brand} ${booking.bike_detail.model} (${booking.bike_detail.registration_number})`
                  : "—",
              },
              { label: "Total", value: `₹${booking.total_amount}` },
              { label: "Due", value: `₹${booking.amount_due}` },
              { label: "Advance paid", value: `₹${booking.advance_paid}` },
            ]}
          />
        </Card>

        <Card className="overflow-hidden p-0">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--color-border)]">
            <div>
              <p className="text-sm font-medium">
                {serviceMode === "pickup" ? "Route to you" : "Route to workshop"}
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

        {booking.estimate_items && booking.estimate_items.length > 0 && (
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

        <Card className="p-4 space-y-3">
          <h3 className="font-semibold">Actions</h3>
          <div className="flex flex-wrap gap-2">
            {user?.role === "customer" &&
              ["payment_pending", "completed", "waiting_approval"].includes(status) && (
                <UpiPaymentPanel
                  bookingId={booking.id}
                  purpose="final"
                  amountLabel={`₹${booking.amount_due}`}
                  onPaid={refetch}
                />
              )}
            {user?.role === "customer" && status === "requested" && (
              <UpiPaymentPanel
                bookingId={booking.id}
                purpose="advance"
                amountLabel="advance"
                onPaid={refetch}
              />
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
                ) : (
                  <Button type="button" onClick={() => setAcceptConfirm(true)}>
                    Accept job
                  </Button>
                )}
              </>
            )}
            {user?.role === "mechanic" &&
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
            {user?.role === "mechanic" && nextStatus && (
              <Button
                type="button"
                disabled={updating}
                onClick={async () => {
                  try {
                    await updateStatus({ id: booking.id, status: nextStatus }).unwrap();
                    refetch();
                    enqueueSnackbar(`Marked ${STATUS_LABELS[nextStatus]}`, { variant: "success" });
                  } catch {
                    enqueueSnackbar("Invalid transition", { variant: "error" });
                  }
                }}
              >
                {updating ? "Updating…" : `Mark ${STATUS_LABELS[nextStatus]}`}
              </Button>
            )}
          </div>

          {user?.role === "mechanic" &&
            ["in_service", "accepted", "on_the_way", "waiting_approval"].includes(status) && (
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
                <div className="sm:col-span-3">
                  <Button type="button" disabled={estimating} onClick={addEstimate}>
                    {estimating ? "Sending…" : "Submit estimate"}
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
        <h3 className="font-semibold mb-3">Chat</h3>
        <div className="flex-1 overflow-y-auto space-y-2 text-sm mb-3 pr-1">
          {chat.length === 0 && (
            <p className="text-sm text-muted py-8 text-center">No messages yet. Say hello!</p>
          )}
          {chat.map((m: { id: number; sender_name: string; body: string }) => {
            const mine =
              m.sender_name === user?.full_name ||
              m.sender_name === user?.email ||
              m.sender_name === `${user?.first_name} ${user?.last_name}`.trim();
            return (
              <div
                key={m.id}
                className={`flex ${mine ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 ${
                    mine
                      ? "bg-[var(--color-forest)] text-white rounded-br-md"
                      : "bg-[var(--color-border)]/40 rounded-bl-md"
                  }`}
                >
                  {!mine && <p className="text-[10px] opacity-70 mb-0.5">{m.sender_name}</p>}
                  <p className="m-0">{m.body}</p>
                </div>
              </div>
            );
          })}
        </div>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!message.trim()) return;
            await sendChat({ bookingId, body: message });
            setMessage("");
            refetchChat();
          }}
        >
          <label className="sr-only" htmlFor="chat-message">
            Message
          </label>
          <input
            id="chat-message"
            className="ui-field flex-1"
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Message…"
          />
          <Button type="submit">Send</Button>
        </form>
      </aside>
    </div>
  );
}
