import { useState } from "react";
import { Link } from "react-router-dom";
import {
  useGetBookingsQuery,
  useGetBikesQuery,
  useMechanicReviewsQuery,
  useNearbyMechanicsQuery,
} from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import StatusBadge from "../../components/StatusBadge";
import LocationMap from "../../components/LocationMap";
import {
  BookingListCard,
  ButtonLink,
  Card,
  EmptyState,
  KpiCard,
  LoadingState,
  PageSection,
} from "../../components/ui";
import type { BookingStatus } from "../../types";
import { SERVICE_TYPES } from "../../types";

export default function CustomerDashboard() {
  const user = useAppSelector((s) => s.auth.user);
  const { data: bikes = [], isLoading: bikesLoading } = useGetBikesQuery();
  const { data: bookings = [], isLoading: bookingsLoading } = useGetBookingsQuery();
  const lat = Number(user?.latitude) || 13.0827;
  const lng = Number(user?.longitude) || 80.2707;
  const { data: nearby = [] } = useNearbyMechanicsQuery({ lat, lng });
  const [previewMechanicId, setPreviewMechanicId] = useState<number | null>(null);
  const previewMechanic = nearby.find((m) => m.id === previewMechanicId);
  const { data: previewReviews = [], isFetching: previewReviewsLoading } = useMechanicReviewsQuery(
    previewMechanicId!,
    { skip: !previewMechanicId },
  );

  const active = bookings.filter(
    (b) => !["closed", "cancelled", "rejected", "paid"].includes(b.status),
  );
  const activeBooking = active[0];
  const recent = bookings.slice(0, 4);
  const primaryBike = bikes.find((b) => b.is_primary) || bikes[0];

  const serviceLabel = (code: string) =>
    SERVICE_TYPES.find((s) => s.value === code)?.label || code.replace(/_/g, " ");

  return (
    <div className="page-stack animate-fade-up">
      <section className="relative overflow-hidden rounded-2xl min-h-[180px] text-white">
        <div className="absolute inset-0 bg-gradient-to-br from-[var(--color-forest)] via-[#245c44] to-[var(--color-leaf)]" />
        <div className="relative z-10 flex flex-wrap items-end justify-between gap-4 p-6 md:p-8">
          <div className="max-w-lg">
            <p className="text-[var(--color-amber)] text-xs font-bold uppercase tracking-[0.2em] mb-2">
              Chennai · Doorstep service
            </p>
            <h1 className="font-display text-3xl md:text-4xl font-bold leading-tight">
              Vanakkam, {user?.first_name || "rider"}
            </h1>
            <p className="mt-2 text-white/85 text-sm md:text-base">
              {primaryBike
                ? `Your ${primaryBike.brand} ${primaryBike.model} is ready for service anytime.`
                : "Add your bike and book a trusted mechanic in minutes."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <ButtonLink to="/bookings/new" variant="amber">
              New service request
            </ButtonLink>
            <ButtonLink to="/bikes" variant="secondary" className="!border-white/40 !text-white">
              My bikes
            </ButtonLink>
          </div>
        </div>
      </section>

      {activeBooking && (
        <Card className="p-4 md:p-5 border-[var(--color-leaf)]/40">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-[var(--color-leaf)]">
                Active booking
              </p>
              <p className="font-display text-xl font-semibold mt-1">
                {serviceLabel(activeBooking.service_type)}
              </p>
              <p className="text-xs opacity-55 font-mono mt-0.5">{activeBooking.booking_number}</p>
            </div>
            <StatusBadge status={activeBooking.status} />
          </div>
          <p className="text-sm mt-2 opacity-75 line-clamp-2">{activeBooking.issue_description}</p>
          <div className="mt-3">
            <ButtonLink to={`/bookings/${activeBooking.id}`} variant="primary" className="text-sm">
              Track & chat
            </ButtonLink>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard
          label="Garage bikes"
          value={bikes.length}
          hint={primaryBike ? `${primaryBike.brand} ${primaryBike.model}` : "Add a bike"}
          to="/bikes"
        />
        <KpiCard label="Active jobs" value={active.length} hint="In progress" to="/bookings" />
        <KpiCard label="Total bookings" value={bookings.length} hint="All time" to="/bookings" />
        <KpiCard label="Mechanics nearby" value={nearby.length} hint="Online within range" accent />
      </div>

      <div className="grid sm:grid-cols-3 gap-3">
        <QuickAction to="/bookings/new" title="Book service" desc="Puncture, battery, full service…" />
        <QuickAction to="/bookings" title="Track bookings" desc="Live status and chat" />
        <QuickAction to="/payments" title="Payments" desc="Invoices and history" />
      </div>

      <div className="grid lg:grid-cols-5 gap-6">
        <section className="lg:col-span-3">
          <PageSection
            title="Recent bookings"
            actions={
              <Link to="/bookings" className="text-sm font-semibold text-[var(--color-leaf)] no-underline">
                View all →
              </Link>
            }
          >
          {bookingsLoading ? (
            <LoadingState label="Loading bookings" />
          ) : recent.length === 0 ? (
            <EmptyState
              title="No bookings yet"
              description="Raise your first request and a mechanic will reach your gate."
              action={<ButtonLink to="/bookings/new">Book now</ButtonLink>}
            />
          ) : (
            <ul className="space-y-3">
              {recent.map((b) => (
                <li key={b.id}>
                  <BookingListCard
                    to={`/bookings/${b.id}`}
                    bookingNumber={b.booking_number}
                    title={serviceLabel(b.service_type)}
                    subtitle={b.issue_description}
                    status={b.status as BookingStatus}
                  />
                </li>
              ))}
            </ul>
          )}
          </PageSection>
        </section>

        <section className="lg:col-span-2">
          <PageSection title="Mechanics near you">
          <Card className="overflow-hidden p-0">
            <div className="aspect-[16/9] min-h-[180px] max-h-[220px]">
            <LocationMap
              lat={lat}
              lng={lng}
              height="100%"
              markers={nearby
                .filter((m) => m.current_latitude && m.current_longitude)
                .map((m) => ({
                  lat: Number(m.current_latitude),
                  lng: Number(m.current_longitude),
                  label: `${m.user.full_name} · ${m.distance_km} km`,
                }))}
            />
            </div>
            <div className="divide-y divide-[var(--color-border)]">
              {nearby.slice(0, 5).map((m) => {
                const open = previewMechanicId === m.id;
                return (
                  <div key={m.id}>
                    <button
                      type="button"
                      onClick={() => setPreviewMechanicId(open ? null : m.id)}
                      className="w-full flex items-center justify-between gap-2 px-4 py-3 text-left bg-transparent border-0 cursor-pointer hover:bg-[var(--color-border)]/30"
                      aria-expanded={open}
                    >
                      <div>
                        <p className="text-sm font-semibold">{m.user.full_name}</p>
                        <p className="text-xs opacity-50">
                          ★ {m.rating_avg} ({m.rating_count}) · {m.jobs_completed} jobs
                        </p>
                      </div>
                      <span className="rounded-md bg-[var(--color-forest)]/10 px-2 py-1 text-xs font-bold text-[var(--color-forest)]">
                        {m.distance_km ?? "—"} km
                      </span>
                    </button>
                    {open && previewMechanic && (
                      <div className="px-4 pb-4 space-y-3 bg-[var(--color-border)]/15">
                        {previewReviewsLoading && <p className="text-xs opacity-50">Loading reviews…</p>}
                        {!previewReviewsLoading && previewReviews.length === 0 && (
                          <p className="text-xs opacity-55">No reviews yet for this mechanic.</p>
                        )}
                        <ul className="space-y-2 max-h-36 overflow-y-auto">
                          {previewReviews.slice(0, 4).map((r) => (
                            <li key={r.id} className="rounded-lg border border-[var(--color-border)] px-3 py-2">
                              <div className="flex justify-between gap-2 text-xs">
                                <span className="font-semibold">{r.customer_name || "Customer"}</span>
                                <span className="text-[var(--color-amber)]">{"★".repeat(r.rating)}</span>
                              </div>
                              {r.comment && <p className="text-sm mt-1 opacity-80">{r.comment}</p>}
                            </li>
                          ))}
                        </ul>
                        <ButtonLink to={`/bookings/new?mechanic=${m.id}`} className="text-sm w-full">
                          Request this mechanic
                        </ButtonLink>
                      </div>
                    )}
                  </div>
                );
              })}
              {nearby.length === 0 && (
                <p className="px-4 py-4 text-sm opacity-55">No online mechanics nearby right now.</p>
              )}
            </div>
          </Card>
          </PageSection>

          {!bikesLoading && bikes.length === 0 && (
            <Link
              to="/bikes"
              className="block rounded-xl bg-[var(--color-amber)]/15 border border-[var(--color-amber)]/40 px-4 py-3 text-sm font-semibold text-[var(--color-ink)] no-underline"
            >
              Add your first bike to start booking →
            </Link>
          )}
        </section>
      </div>
    </div>
  );
}

function QuickAction({ to, title, desc }: { to: string; title: string; desc: string }) {
  return (
    <Link
      to={to}
      className="ui-card px-4 py-4 no-underline text-[var(--color-ink)] transition hover:border-[var(--color-leaf)] hover:shadow-sm"
    >
      <p className="font-display font-semibold">{title}</p>
      <p className="text-xs opacity-55 mt-1">{desc}</p>
    </Link>
  );
}
