import LoadError from "../../components/LoadError";
import { useMemo, useState } from "react";
import { useGetBookingsQuery } from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import {
  BookingListCard,
  ButtonLink,
  EmptyState,
  FilterChips,
  LoadingState,
  PageHeader,
} from "../../components/ui";
import type { BookingStatus } from "../../types";
import { useServiceVertical } from "../../hooks/useServiceVertical";
import { verticalPaths } from "../../lib/verticalPaths";

const FILTERS: { key: string; label: string; match?: (s: string) => boolean }[] = [
  { key: "all", label: "All" },
  {
    key: "active",
    label: "Active",
    match: (s) => !["closed", "cancelled", "rejected", "timed_out", "paid"].includes(s),
  },
  { key: "requested", label: "Requested", match: (s) => s === "requested" },
  {
    key: "in_progress",
    label: "In progress",
    match: (s) =>
      [
        "accepted",
        "on_the_way",
        "vehicle_picked_up",
        "on_the_way_to_workshop",
        "in_service",
        "awaiting_repair_approval",
        "repair_finished",
        "waiting_approval",
        "return_from_workshop",
        "return_on_the_way",
        "return_delivered",
      ].includes(s),
  },
  {
    key: "payment",
    label: "Payment",
    match: (s) => ["payment_pending", "completed"].includes(s),
  },
  { key: "done", label: "Done", match: (s) => ["paid", "closed"].includes(s) },
];

export default function BookingsPage() {
  const user = useAppSelector((s) => s.auth.user);
  const vertical = useServiceVertical();
  const isCustomer = user?.role === "customer";
  const bookingQuery = isCustomer ? { vertical } : undefined;
  const { data: bookings = [], isLoading, isError, refetch } = useGetBookingsQuery(bookingQuery);
  const [filter, setFilter] = useState("all");
  const isMechanic = user?.role === "mechanic";
  const paths = verticalPaths;

  const filtered = useMemo(() => {
    const f = FILTERS.find((x) => x.key === filter);
    if (!f || !f.match) return bookings;
    return bookings.filter((b) => f.match!(b.status));
  }, [bookings, filter]);

  return (
    <div>
      <PageHeader
        title={isMechanic ? "My jobs" : isCustomer ? "Bookings" : "All bookings"}
        subtitle={
          isMechanic
            ? "Accepted and assigned service jobs"
            : vertical === "car"
              ? "Every garage job, with its status and bill"
              : "Open one to track it, chat or pay"
        }
        actions={
          isCustomer ? (
            <ButtonLink to={paths.newBooking(vertical)} className="text-sm">
              Book service
            </ButtonLink>
          ) : undefined
        }
      />

      <FilterChips
        options={FILTERS.map((f) => ({ key: f.key, label: f.label }))}
        value={filter}
        onChange={setFilter}
        ariaLabel="Filter bookings"
      />

      {isLoading ? (
        <LoadingState label="Loading bookings" />
      ) : isError && bookings.length === 0 ? (
        <LoadError onRetry={refetch} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No bookings found"
          description={isCustomer ? "Nothing here yet. Book a service to get started." : "Nothing matches this filter."}
          action={
            isCustomer ? <ButtonLink to={paths.newBooking(vertical)}>Book service</ButtonLink> : undefined
          }
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((b) => {
            const showWorkApproval =
              isCustomer &&
              (b.status === "in_service" || b.status === "awaiting_repair_approval");
            return (
              <li key={b.id} className="space-y-2">
                <BookingListCard
                  to={`/bookings/${b.id}`}
                  bookingNumber={b.booking_number}
                  title={b.service_type.replace(/_/g, " ")}
                  subtitle={`₹${b.total_amount}, booked ${new Date(b.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}`}
                  status={b.status as BookingStatus}
                  service={b.service_type}
                  plate={b.bike_detail?.registration_number || b.car_detail?.registration_number}
                />
                {showWorkApproval && (
                  <ButtonLink
                    to={`/bookings/${b.id}/work-approval`}
                    variant={b.status === "awaiting_repair_approval" ? "primary" : "secondary"}
                    className="text-sm"
                  >
                    Work approval
                  </ButtonLink>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
