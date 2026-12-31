import LoadError from "../../components/LoadError";
import { useEffect, useMemo, useState } from "react";
import { useSnackbar } from "notistack";
import {
  useGetMechanicMeQuery,
  useUpdateMechanicMeMutation,
  useNearbyRequestsQuery,
  useAcceptBookingMutation,
  useRejectBookingMutation,
  useSetAvailabilityMutation,
  useUpdateLocationMutation,
  useRegisterMechanicMutation,
  useGetBookingsQuery,
  useGetWorkshopContextQuery,
  useGetWorkshopMyLegsQuery,
  useUpdateColleagueRunAvailabilityMutation,
  useDrivingRouteQuery,
} from "../../app/api";
import { Link } from "react-router-dom";
import StatusBadge from "../../components/StatusBadge";
import LocationMap from "../../components/LocationMap";
import { useAppSelector } from "../../hooks/redux";
import {
  googleMapsDirectionsUrl,
  googleMapsSearchUrl,
  roundGpsCoord,
  mechanicMapPoint,
} from "../../lib/maps";
import {
  Button,
  ButtonLink,
  BookingListCard,
  Card,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
} from "../../components/ui";
import type { BookingStatus } from "../../types";
import NumberPlate from "../../components/brand/NumberPlate";
import { ratingText } from "../../lib/numberPlate";
import NewRequestsCard from "./NewRequestsCard";

const GPS_FRESH_MS = 30 * 60_000;

function gpsIsFresh(updatedAt?: string | null): boolean {
  return Boolean(updatedAt) && Date.now() - new Date(updatedAt!).getTime() < GPS_FRESH_MS;
}

export default function MechanicDashboard() {
  const user = useAppSelector((s) => s.auth.user);
  const { data: profile, isLoading, error, refetch } = useGetMechanicMeQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  const { data: jobs = [] } = useGetBookingsQuery(undefined, {
    skip: user?.role !== "mechanic",
    pollingInterval: 30000,
  });
  const { data: workshopCtx } = useGetWorkshopContextQuery(undefined, {
    skip: user?.role !== "mechanic",
    pollingInterval: 30000,
  });
  const isWorkshopColleague = workshopCtx?.workshop_role === "colleague";
  const legSummary = workshopCtx?.leg_summary;
  const { data: myLegs = [] } = useGetWorkshopMyLegsQuery(undefined, {
    skip: user?.role !== "mechanic" || !isWorkshopColleague,
    pollingInterval: 30000,
  });
  const [updateRunAvailability, { isLoading: togglingAvailability }] =
    useUpdateColleagueRunAvailabilityMutation();
  const availableForRuns = workshopCtx?.available_for_runs !== false;
  const completedLegRows = myLegs.filter((l) => l.status === "completed");
  const openLegRows = myLegs.filter((l) => l.status === "pending" || l.status === "active");
  const [dashPanel, setDashPanel] = useState<"active" | "history" | null>(null);
  const [registerMechanic, { isLoading: registering }] = useRegisterMechanicMutation();
  const [setAvailability, { isLoading: toggling }] = useSetAvailabilityMutation();
  const [updateLocation, { isLoading: locating }] = useUpdateLocationMutation();
  const [updateMechanicMe, { isLoading: savingUpi }] = useUpdateMechanicMeMutation();
  const [upiId, setUpiId] = useState("");
  const [upiName, setUpiName] = useState("");
  const { enqueueSnackbar } = useSnackbar();

  useEffect(() => {
    if (profile) {
      setUpiId(profile.upi_id || "");
      setUpiName(profile.upi_display_name || "");
    }
  }, [profile]);

  if (user?.role !== "mechanic") {
    return <EmptyState title="Mechanic access only" description="Sign in with a mechanic account." />;
  }

  if (error && (error as { status?: number }).status === 404) {
    return (
      <div className="max-w-lg space-y-4">
        <PageHeader
          title="Complete mechanic profile"
          subtitle="Admin approval is required before you can go online."
        />
        <Card className="p-5 space-y-3">
          <p className="text-sm opacity-70">
            We’ll create a starter Chennai profile. You can refine specialties after approval.
          </p>
          <Button
            disabled={registering}
            onClick={async () => {
              await registerMechanic({
                experience_years: 3,
                bio: "Two-wheeler mechanic in Chennai",
                specialties: ["general_service", "breakdown", "puncture"],
                service_areas: ["Chennai"],
                service_radius_km: 10,
                base_latitude: 13.0827,
                base_longitude: 80.2707,
              });
              enqueueSnackbar("Profile submitted for approval", { variant: "success" });
              refetch();
            }}
          >
            {registering ? "Submitting…" : "Submit profile"}
          </Button>
        </Card>
      </div>
    );
  }

  if (error && !profile) return <LoadError onRetry={refetch} />;
  if (isLoading || !profile) return <LoadingState label="Loading mechanic dashboard" />;

  const activeJobs = jobs.filter(
    (b) => !["requested", "closed", "cancelled", "rejected", "timed_out", "paid"].includes(b.status),
  );
  const historyJobs = jobs.filter((b) => ["paid", "closed"].includes(b.status));
  const nextJob = activeJobs[0];

  const toggleOnline = async () => {
    if (profile.approval_status !== "approved") {
      enqueueSnackbar("Profile must be approved before going online", { variant: "warning" });
      return;
    }
    try {
      await setAvailability({ is_online: !profile.is_online }).unwrap();
      refetch();
      enqueueSnackbar(profile.is_online ? "You are offline" : "You are online", {
        variant: "success",
      });
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Cannot toggle availability", { variant: "error" });
    }
  };

  const jobListSubtitle = (b: (typeof jobs)[0]) => {
    const when = new Date(b.created_at).toLocaleString("en-IN", {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const place = b.address_line || b.city || "Chennai";
    return `${when} · ${place} · ₹${b.total_amount}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isWorkshopColleague ? "My runs" : "My workshop"}
        subtitle={
          isWorkshopColleague
            ? `Workshop colleague · ${workshopCtx?.owner_name || "assigned runs only"}${
                availableForRuns ? "" : " · unavailable for new runs today"
              }`
            : `${profile.approval_status === "approved" ? "Approved" : `Approval: ${profile.approval_status}`}. ${ratingText(profile.rating_avg, profile.rating_count)}`
        }
        actions={
          isWorkshopColleague ? (
            <div className="flex flex-wrap gap-2 items-center">
              <label className="flex items-center gap-2 text-sm cursor-pointer">
                <input
                  type="checkbox"
                  checked={availableForRuns}
                  disabled={togglingAvailability}
                  onChange={async () => {
                    try {
                      await updateRunAvailability({
                        available_for_runs: !availableForRuns,
                      }).unwrap();
                      enqueueSnackbar(
                        availableForRuns
                          ? "You will not receive new runs until you turn this back on"
                          : "You are available for pickup/return assignments",
                        { variant: "info" },
                      );
                    } catch {
                      enqueueSnackbar("Could not update availability", { variant: "error" });
                    }
                  }}
                />
                Available for runs today
              </label>
              <ButtonLink to="/bookings" variant="secondary">
                My jobs
              </ButtonLink>
            </div>
          ) : (
            <Button
              disabled={toggling || profile.approval_status !== "approved"}
              className={profile.is_online ? "" : "!bg-[var(--color-amber)] !text-[#16241d]"}
              onClick={toggleOnline}
            >
              {toggling ? "Updating…" : profile.is_online ? "Go offline" : "Go online"}
            </Button>
          )
        }
      />

      {workshopCtx && !isWorkshopColleague && <NewRequestsCard />}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {isWorkshopColleague ? (
          <>
            <Stat
              label="Open runs"
              value={String(openLegRows.length)}
              onClick={() => setDashPanel((p) => (p === "active" ? null : "active"))}
              active={dashPanel === "active"}
              hint={dashPanel === "active" ? "Tap to hide" : "Waiting and active"}
            />
            <Stat
              label="Completed runs"
              value={String(completedLegRows.length)}
              onClick={() => setDashPanel((p) => (p === "history" ? null : "history"))}
              active={dashPanel === "history"}
              hint={dashPanel === "history" ? "Tap to hide" : "Finished pickup/return runs"}
            />
            <Stat
              label="Run earnings"
              value={`₹${legSummary?.total_earnings ?? "0"}`}
              hint="From completed colleague runs"
            />
            <Stat
              label="Pending payout"
              value={`₹${legSummary?.pending_payout ?? "0"}`}
              hint={
                legSummary?.pending_payout && legSummary.pending_payout !== "0"
                  ? "Awaiting owner confirmation"
                  : "Paid runs only"
              }
            />
          </>
        ) : (
          <>
            <Stat
              label="Online"
              value={profile.is_online ? "Yes" : "No"}
              accent={profile.is_online}
              onClick={toggleOnline}
              disabled={toggling || profile.approval_status !== "approved"}
              active={profile.is_online}
              hint={
                profile.approval_status !== "approved"
                  ? "Awaiting approval"
                  : profile.is_online
                    ? "Tap to go offline"
                    : "Tap to go online"
              }
            />
            <Stat
              label="Active jobs"
              value={String(activeJobs.length)}
              onClick={() => setDashPanel((p) => (p === "active" ? null : "active"))}
              active={dashPanel === "active"}
              hint={dashPanel === "active" ? "Tap to hide" : "Tap for job list & status"}
            />
            <Stat
              label="Jobs done"
              value={String(profile.jobs_completed)}
              onClick={() => setDashPanel((p) => (p === "history" ? null : "history"))}
              active={dashPanel === "history"}
              hint={dashPanel === "history" ? "Tap to hide" : "Tap for completed jobs"}
            />
            <Stat label="Earnings" value={`₹${profile.total_earnings}`} hint="From completed jobs" />
          </>
        )}
      </div>

      {dashPanel === "active" && (
        <Card className="p-5 space-y-3 border-[var(--color-leaf)]/30">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">Active jobs</h2>
              <p className="text-sm opacity-60">
                Open a job to update status, chat, and payments.
              </p>
            </div>
            <ButtonLink to="/bookings" variant="secondary" className="text-sm">
              My Jobs
            </ButtonLink>
          </div>
          {isWorkshopColleague ? (
            openLegRows.length === 0 ? (
              <EmptyState
                title="No open runs"
                description="Your owner will send pickup or return requests."
              />
            ) : (
              <ul className="space-y-2">
                {openLegRows.map((leg) => (
                  <li key={leg.id}>
                    <BookingListCard
                      to={`/bookings/${leg.booking_id}`}
                      bookingNumber={leg.booking_number}
                      title={leg.leg_label}
                      subtitle={
                        leg.status === "pending"
                          ? `Accept the task to start · earn at least ₹${leg.expected_payout ?? "0"}`
                          : "Mark status steps on the booking"
                      }
                      status={leg.status === "pending" ? "requested" : "on_the_way"}
                    />
                  </li>
                ))}
              </ul>
            )
          ) : activeJobs.length === 0 ? (
            <EmptyState
              title="No active jobs"
              description="Accept a nearby request or wait for a customer assignment."
              action={<ButtonLink to="/mechanic/requests">Nearby jobs</ButtonLink>}
            />
          ) : (
            <ul className="space-y-2">
              {[...activeJobs]
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .map((b) => (
                  <li key={b.id}>
                    <BookingListCard
                      to={`/bookings/${b.id}`}
                      bookingNumber={b.booking_number}
                      service={b.service_type}
                      plate={b.bike_detail?.registration_number || b.car_detail?.registration_number}
                      title={b.service_type.replace(/_/g, " ")}
                      subtitle={`${jobListSubtitle(b)} · ${b.issue_description.slice(0, 80)}${b.issue_description.length > 80 ? "…" : ""}`}
                      status={b.status as BookingStatus}
                    />
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}

      {dashPanel === "history" && (
        <Card className="p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-semibold">
                {isWorkshopColleague ? "Completed runs" : "Job history"}
              </h2>
              <p className="text-sm opacity-60">
                {isWorkshopColleague
                  ? `Handoff completed · ₹${legSummary?.total_earnings ?? "0"} earned from runs`
                  : `Paid and closed jobs · ${profile.jobs_completed} completed on profile`}
              </p>
            </div>
            <ButtonLink to="/bookings" variant="secondary" className="text-sm">
              All bookings
            </ButtonLink>
          </div>
          {isWorkshopColleague ? (
            completedLegRows.length === 0 ? (
              <EmptyState
                title="No completed runs yet"
                description="Each finished pickup or return run appears here with payout."
              />
            ) : (
              <ul className="space-y-2">
                {completedLegRows.map((leg) => (
                  <li key={leg.id}>
                    <BookingListCard
                      to={`/bookings/${leg.booking_id}`}
                      bookingNumber={leg.booking_number}
                      title={leg.leg_label}
                      subtitle={
                        leg.payout_paid_at
                          ? `Paid ₹${leg.payout_amount} · ${new Date(leg.payout_paid_at).toLocaleString("en-IN")}`
                          : `Awaiting pay ₹${leg.payout_amount} · run finished`
                      }
                      status={leg.payout_paid_at ? "closed" : "payment_pending"}
                    />
                  </li>
                ))}
              </ul>
            )
          ) : historyJobs.length === 0 ? (
            <EmptyState
              title="No completed jobs yet"
              description="Finished jobs appear here after payment and closure."
            />
          ) : (
            <ul className="space-y-2">
              {[...historyJobs]
                .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                .map((b) => (
                  <li key={b.id}>
                    <BookingListCard
                      to={`/bookings/${b.id}`}
                      bookingNumber={b.booking_number}
                      service={b.service_type}
                      plate={b.bike_detail?.registration_number || b.car_detail?.registration_number}
                      title={b.service_type.replace(/_/g, " ")}
                      subtitle={jobListSubtitle(b)}
                      status={b.status as BookingStatus}
                    />
                  </li>
                ))}
            </ul>
          )}
        </Card>
      )}

      {isWorkshopColleague ? (
        openLegRows[0] ? (
          <Card className="p-5 border-[var(--color-leaf)]/40">
            <p className="text-xs font-bold text-[var(--color-leaf)]">
              Next run
            </p>
            <div className="flex flex-wrap items-start justify-between gap-3 mt-2">
              <div>
                <p className="font-display text-xl font-semibold">{openLegRows[0].booking_number}</p>
                <p className="text-sm opacity-70 mt-0.5">{openLegRows[0].leg_label}</p>
                {openLegRows[0].expected_payout && (
                  <p className="text-sm font-semibold text-[var(--color-forest)] mt-1">
                    You earn at least ₹{openLegRows[0].expected_payout}
                  </p>
                )}
              </div>
              <StatusBadge
                status={openLegRows[0].status === "pending" ? "requested" : "on_the_way"}
              />
            </div>
            <div className="mt-3">
              <ButtonLink to={`/bookings/${openLegRows[0].booking_id}`}>Open run</ButtonLink>
            </div>
          </Card>
        ) : (
          <EmptyState
            title="No open runs"
            description="When your owner assigns a pickup or return run, it will appear here."
          />
        )
      ) : nextJob ? (
        <Card className="p-5 border-[var(--color-leaf)]/40">
          <p className="text-xs font-bold text-[var(--color-leaf)]">
            Next job
          </p>
          <div className="flex flex-wrap items-start justify-between gap-3 mt-2">
            <div>
              <h2 className="m-0 text-2xl font-bold leading-tight first-letter:uppercase">
                {nextJob.service_type.replace(/_/g, " ")}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <NumberPlate
                  registration={nextJob.bike_detail?.registration_number || nextJob.car_detail?.registration_number}
                />
                <span className="text-sm text-muted">{nextJob.booking_number}</span>
              </div>
            </div>
            <StatusBadge status={nextJob.status} />
          </div>
          <p className="text-sm mt-2 opacity-75 line-clamp-2">{nextJob.issue_description}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <ButtonLink to={`/bookings/${nextJob.id}`}>Open job</ButtonLink>
          </div>
        </Card>
      ) : (
        <EmptyState
          title="No active jobs"
          description={
            profile.is_online
              ? "You are online. New requests appear here on their own."
              : "Go online to receive requests."
          }
          action={<ButtonLink to="/mechanic/requests">Nearby jobs</ButtonLink>}
        />
      )}

      {!isWorkshopColleague && (
      <Card className="p-4 space-y-4">
        <div>
          <p className="font-semibold text-sm">UPI payments</p>
          <p className="text-xs opacity-60 mb-2">Customers pay this UPI ID when they complete a job.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field
              label="UPI ID"
              placeholder="name@paytm"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
            />
            <Field
              label="Display name"
              placeholder="Your shop name"
              value={upiName}
              onChange={(e) => setUpiName(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="secondary"
            className="mt-2"
            disabled={savingUpi}
            onClick={async () => {
              try {
                await updateMechanicMe({
                  upi_id: upiId.trim(),
                  upi_display_name: upiName.trim(),
                }).unwrap();
                enqueueSnackbar("UPI details saved", { variant: "success" });
                refetch();
              } catch {
                enqueueSnackbar("Could not save UPI", { variant: "error" });
              }
            }}
          >
            {savingUpi ? "Saving…" : "Save UPI"}
          </Button>
        </div>
      </Card>
      )}

      <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="font-semibold text-sm">Service location</p>
          <p className="text-xs opacity-60">
            {isWorkshopColleague
              ? "Shared with the customer only when you share a trip."
              : gpsIsFresh(profile.location_updated_at)
                ? `Radius ${profile.service_radius_km} km · customers see your current GPS position`
                : `Radius ${profile.service_radius_km} km · no recent GPS, so distance is measured from your workshop. Tap Update GPS.`}
          </p>
        </div>
        <Button
          type="button"
          variant="secondary"
          disabled={locating}
          onClick={() => {
            navigator.geolocation.getCurrentPosition(
              async (pos) => {
                try {
                  await updateLocation({
                    latitude: roundGpsCoord(pos.coords.latitude),
                    longitude: roundGpsCoord(pos.coords.longitude),
                  }).unwrap();
                  enqueueSnackbar("Location updated", { variant: "success" });
                  refetch();
                } catch {
                  enqueueSnackbar("Could not update location", { variant: "error" });
                }
              },
              () => enqueueSnackbar("GPS permission denied", { variant: "error" }),
            );
          }}
        >
          {locating ? "Updating…" : "Update GPS"}
        </Button>
      </Card>
    </div>
  );
}

export function NearbyRequestsPage() {
  const { data: requests = [], isLoading, refetch, isFetching } = useNearbyRequestsQuery(undefined, {
    pollingInterval: 15000,
  });
  const { data: profile, refetch: refetchProfile } = useGetMechanicMeQuery();
  const [updateLocation] = useUpdateLocationMutation();
  const [accept, { isLoading: accepting }] = useAcceptBookingMutation();
  const [rejectBooking, { isLoading: rejecting }] = useRejectBookingMutation();
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("Not available for this job");
  const [highlightId, setHighlightId] = useState<number | null>(null);
  const { enqueueSnackbar } = useSnackbar();

  const sorted = useMemo(
    () => [...requests].sort((a, b) => Number(a.distance_km || 99) - Number(b.distance_km || 99)),
    [requests],
  );

  useEffect(() => {
    if (sorted.length === 0) {
      setHighlightId(null);
      return;
    }
    if (!highlightId || !sorted.some((b) => b.id === highlightId)) {
      setHighlightId(sorted[0].id);
    }
  }, [sorted, highlightId]);

  const selected = sorted.find((b) => b.id === highlightId) ?? sorted[0] ?? null;
  const serviceMode =
    selected?.service_mode || (selected?.requires_pickup ? "pickup" : "workshop_visit");
  const mechanicPoint = mechanicMapPoint(profile, serviceMode);
  const customerPoint =
    selected?.latitude != null && selected?.longitude != null
      ? { lat: Number(selected.latitude), lng: Number(selected.longitude) }
      : null;

  const routeQueryArgs = useMemo(() => {
    if (!mechanicPoint || !customerPoint) return null;
    if (serviceMode === "pickup") {
      return {
        from_lat: mechanicPoint.lat,
        from_lng: mechanicPoint.lng,
        to_lat: customerPoint.lat,
        to_lng: customerPoint.lng,
      };
    }
    return {
      from_lat: customerPoint.lat,
      from_lng: customerPoint.lng,
      to_lat: mechanicPoint.lat,
      to_lng: mechanicPoint.lng,
    };
  }, [mechanicPoint, customerPoint, serviceMode]);

  const { data: drivingRoute, isFetching: routeLoading, isError: routeError } = useDrivingRouteQuery(
    routeQueryArgs!,
    { skip: !routeQueryArgs },
  );

  const mapCenter = mechanicPoint ||
    customerPoint || {
      lat: Number(profile?.current_latitude) || 13.0827,
      lng: Number(profile?.current_longitude) || 80.2707,
    };

  const mapMarkers = sorted
    .filter((b) => b.latitude && b.longitude)
    .map((b) => ({
      lat: Number(b.latitude),
      lng: Number(b.longitude),
      label: `${b.booking_number} · ${b.distance_km ?? "?"} km`,
    }));

  if (isLoading) return <LoadingState label="Loading nearby requests" />;

  return (
    <div className=" space-y-4">
      <PageHeader
        title="Nearby requests"
        subtitle={
          profile?.is_online
            ? `Online · ${sorted.length} open job${sorted.length === 1 ? "" : "s"} in your radius`
            : "Go online on the dashboard to receive jobs"
        }
        actions={
          <>
            <Button type="button" variant="secondary" className="text-sm" onClick={() => refetch()}>
              {isFetching ? "Refreshing…" : "Refresh list"}
            </Button>
            <Button
              type="button"
              variant="secondary"
              className="text-sm"
              onClick={() => {
                navigator.geolocation.getCurrentPosition(
                  async (pos) => {
                    try {
                      await updateLocation({
                        latitude: roundGpsCoord(pos.coords.latitude),
                        longitude: roundGpsCoord(pos.coords.longitude),
                      }).unwrap();
                      refetchProfile();
                      refetch();
                      enqueueSnackbar("GPS updated", { variant: "success" });
                    } catch {
                      enqueueSnackbar("Could not update GPS", { variant: "error" });
                    }
                  },
                  () => enqueueSnackbar("GPS permission denied", { variant: "error" }),
                );
              }}
            >
              Update GPS
            </Button>
          </>
        }
      />

      <div className="grid lg:grid-cols-2 gap-4 lg:gap-6 lg:items-start">
        {/* Left: open requests */}
        <section className="flex flex-col min-h-0">
          <div className="flex items-center justify-between gap-2 mb-3">
            <h2 className="font-display text-lg font-semibold">Open requests</h2>
            <span className="text-xs font-semibold rounded-full bg-[var(--color-forest)]/10 text-[var(--color-forest)] px-2.5 py-1">
              {sorted.length} nearby
            </span>
          </div>

          <div className="flex-1 min-h-[280px] lg:min-h-0 overflow-y-auto pr-1 space-y-3">
            {sorted.length === 0 ? (
              <EmptyState
                title="No open requests nearby"
                description="Stay online, update GPS on the dashboard, and ask a customer to raise a new request in your area."
              />
            ) : (
              <ul className="space-y-3">
                {sorted.map((b) => (
                  <li key={b.id}>
                    <div
                      role="button"
                      tabIndex={0}
                      onClick={() => setHighlightId(b.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          setHighlightId(b.id);
                        }
                      }}
                      className={`ui-card p-4 cursor-pointer transition-shadow ${
                        highlightId === b.id
                          ? "ring-2 ring-[var(--color-forest)] shadow-md"
                          : "hover:shadow-sm"
                      }`}
                    >
                      <div className="flex flex-wrap justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-semibold">{b.booking_number}</p>
                            {b.mechanic_detail && (
                              <span className="text-xs font-bold rounded bg-[var(--color-amber)]/25 px-2 py-0.5">
                                Preferred for you
                              </span>
                            )}
                          </div>
                          <p className="text-sm opacity-70 first-letter:uppercase mt-0.5">
                            {b.service_type.replace(/_/g, " ")} ·{" "}
                            {b.service_mode === "workshop_visit" ? "Workshop visit" : "Pickup"} ·{" "}
                            {b.distance_km ?? "—"} km
                          </p>
                          <p className="text-sm mt-2 line-clamp-3">{b.issue_description}</p>
                          <div className="mt-2">
                            <StatusBadge status={b.status} />
                          </div>
                        </div>
                        <div
                          className="flex flex-col gap-2 min-w-[120px]"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {confirmId === b.id ? (
                            <>
                              <Button
                                disabled={accepting}
                                onClick={async () => {
                                  try {
                                    await accept(b.id).unwrap();
                                    enqueueSnackbar("Job accepted", { variant: "success" });
                                    setConfirmId(null);
                                    refetch();
                                  } catch (e: unknown) {
                                    const detail = (e as { data?: { detail?: string } })?.data?.detail;
                                    enqueueSnackbar(detail || "Accept failed", { variant: "error" });
                                  }
                                }}
                              >
                                {accepting ? "Accepting…" : "Confirm accept"}
                              </Button>
                              <Button variant="secondary" onClick={() => setConfirmId(null)}>
                                Cancel
                              </Button>
                            </>
                          ) : rejectId === b.id ? (
                            <>
                              <input
                                className="ui-field text-xs"
                                value={rejectReason}
                                onChange={(e) => setRejectReason(e.target.value)}
                                placeholder="Reject reason"
                              />
                              <Button
                                disabled={rejecting}
                                onClick={async () => {
                                  try {
                                    await rejectBooking({ id: b.id, reason: rejectReason }).unwrap();
                                    enqueueSnackbar("Request rejected", { variant: "success" });
                                    setRejectId(null);
                                    refetch();
                                  } catch (e: unknown) {
                                    const detail = (e as { data?: { detail?: string } })?.data?.detail;
                                    enqueueSnackbar(detail || "Reject failed", { variant: "error" });
                                  }
                                }}
                              >
                                {rejecting ? "Rejecting…" : "Confirm reject"}
                              </Button>
                              <Button variant="secondary" onClick={() => setRejectId(null)}>
                                Cancel
                              </Button>
                            </>
                          ) : (
                            <>
                              <Button onClick={() => setConfirmId(b.id)}>Accept</Button>
                              <Button variant="secondary" onClick={() => setRejectId(b.id)}>
                                Reject
                              </Button>
                            </>
                          )}
                          {b.latitude != null && b.longitude != null && (
                            <a
                              href={googleMapsSearchUrl(Number(b.latitude), Number(b.longitude))}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-center text-xs no-underline text-[var(--color-leaf)] font-semibold"
                            >
                              Open in maps
                            </a>
                          )}
                          <Link
                            to={`/bookings/${b.id}`}
                            className="text-center text-sm no-underline text-[var(--color-leaf)] font-semibold"
                          >
                            Details
                          </Link>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Right: map */}
        <section className="flex flex-col min-h-0 lg:sticky lg:top-24">
          <h2 className="font-display text-lg font-semibold mb-3 hidden lg:block">Map</h2>
          <Card className="overflow-hidden p-0">
            {selected && (
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-[var(--color-border)]">
                <div>
                  <p className="text-sm font-medium">
                    {selected.booking_number}
                    {serviceMode === "workshop_visit" ? " · to workshop" : " · pickup"}
                  </p>
                  {routeLoading && <p className="text-xs text-muted">Loading route…</p>}
                  {!routeLoading && drivingRoute?.found && drivingRoute.distance_km != null && (
                    <p className="text-xs font-semibold text-[var(--color-forest)]">
                      ~{drivingRoute.distance_km} km by road
                      {drivingRoute.duration_min != null ? ` · ~${drivingRoute.duration_min} min` : ""}
                      <span className="font-normal text-muted"> · no live traffic</span>
                    </p>
                  )}
                  {!routeLoading && (!routeQueryArgs || routeError || (drivingRoute && !drivingRoute.found)) && (
                    <p className="text-xs text-muted">
                      Road route unavailable · straight-line {selected.distance_km ?? "—"} km
                    </p>
                  )}
                </div>
                {customerPoint && (
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={googleMapsSearchUrl(customerPoint.lat, customerPoint.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ui-btn ui-btn-secondary text-xs no-underline"
                    >
                      Open in maps
                    </a>
                    {routeQueryArgs && (
                      <a
                        href={googleMapsDirectionsUrl(
                          routeQueryArgs.from_lat,
                          routeQueryArgs.from_lng,
                          routeQueryArgs.to_lat,
                          routeQueryArgs.to_lng,
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="ui-btn ui-btn-primary text-xs no-underline"
                      >
                        Directions (traffic)
                      </a>
                    )}
                  </div>
                )}
              </div>
            )}
            <LocationMap
              lat={mapCenter.lat}
              lng={mapCenter.lng}
              height="min(70vh, 640px)"
              centerLabel={serviceMode === "workshop_visit" ? "Your workshop" : "Your location"}
              fitRoute={Boolean(drivingRoute?.found && drivingRoute.positions?.length)}
              routePositions={
                drivingRoute?.found ? (drivingRoute.positions as [number, number][]) : undefined
              }
              markers={mapMarkers}
            />
          </Card>
          <p className="text-xs opacity-55 mt-2 hidden lg:block">
            Tap a request to draw the road route. Open in maps pins the customer; Directions opens
            Google Maps with live traffic.
          </p>
        </section>
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  accent,
  onClick,
  active,
  disabled,
  hint,
}: {
  label: string;
  value: string;
  accent?: boolean;
  onClick?: () => void;
  active?: boolean;
  disabled?: boolean;
  hint?: string;
}) {
  const base =
    "rounded-xl border border-[var(--color-border)] p-4 text-left w-full";
  const themed = accent
    ? "bg-[var(--color-forest)] text-white border-transparent"
    : "bg-[var(--color-surface)]";
  const interactive = Boolean(onClick);
  const ring =
    active && !accent ? "ring-2 ring-[var(--color-leaf)] ring-offset-2 ring-offset-[var(--color-bg)]" : "";
  const hover = interactive && !disabled ? "hover:border-[var(--color-leaf)] cursor-pointer" : "";
  const disabledCls = disabled ? "opacity-60 cursor-not-allowed" : "";

  if (interactive) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={`${base} ${themed} ${ring} ${hover} ${disabledCls} focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--color-leaf)]`}
        aria-pressed={active}
        aria-label={`${label}: ${value}${hint ? `. ${hint}` : ""}`}
      >
        <p className="m-0 text-sm opacity-75">{label}</p>
        <p className="font-display mb-0 mt-1 text-3xl font-bold leading-none">{value}</p>
        {hint ? <p className={`mb-0 mt-1.5 text-sm ${accent ? "opacity-90" : "opacity-70"}`}>{hint}</p> : null}
      </button>
    );
  }

  return (
    <div className={`${base} ${themed}`}>
      <p className="m-0 text-sm opacity-75">{label}</p>
      <p className="font-display mb-0 mt-1 text-3xl font-bold leading-none">{value}</p>
      {hint ? <p className="text-xs mt-2 opacity-55">{hint}</p> : null}
    </div>
  );
}
