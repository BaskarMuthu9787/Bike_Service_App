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
import { STATUS_LABELS, type BookingStatus } from "../../types";

const FILTERS: { key: string; label: string; match?: (s: string) => boolean }[] = [
  { key: "all", label: "All" },
  {
    key: "active",
    label: "Active",
    match: (s) => !["closed", "cancelled", "rejected", "paid"].includes(s),
  },
  { key: "requested", label: "Requested", match: (s) => s === "requested" },
  {
    key: "in_progress",
    label: "In progress",
    match: (s) =>
      ["accepted", "on_the_way", "vehicle_picked_up", "in_service", "waiting_approval"].includes(s),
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
  const { data: bookings = [], isLoading } = useGetBookingsQuery();
  const [filter, setFilter] = useState("all");
  const isCustomer = user?.role === "customer";
  const isMechanic = user?.role === "mechanic";

  const filtered = useMemo(() => {
    const f = FILTERS.find((x) => x.key === filter);
    if (!f || !f.match) return bookings;
    return bookings.filter((b) => f.match!(b.status));
  }, [bookings, filter]);

  return (
    <div className="animate-fade-up">
      <PageHeader
        title={isMechanic ? "My Jobs" : isCustomer ? "Bookings" : "All bookings"}
        subtitle={
          isMechanic
            ? "Accepted and assigned service jobs"
            : "Track status, chat, and payments"
        }
        actions={
          isCustomer ? (
            <ButtonLink to="/bookings/new" className="text-sm">
              + New request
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
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No bookings found"
          description={isCustomer ? "Start with a new service request." : "Nothing matches this filter."}
          action={isCustomer ? <ButtonLink to="/bookings/new">Book service</ButtonLink> : undefined}
        />
      ) : (
        <ul className="space-y-3">
          {filtered.map((b) => (
            <li key={b.id}>
              <BookingListCard
                to={`/bookings/${b.id}`}
                bookingNumber={b.booking_number}
                title={b.service_type.replace(/_/g, " ")}
                subtitle={`${new Date(b.created_at).toLocaleString("en-IN")} · ₹${b.total_amount} · ${b.address_line || b.city}`}
                status={b.status as BookingStatus}
              />
            </li>
          ))}
        </ul>
      )}

      {filter === "all" && bookings.length > 0 && (
        <p className="text-xs opacity-50 mt-3">
          Showing {filtered.length} · statuses:{" "}
          {Object.keys(STATUS_LABELS).length} tracked
        </p>
      )}
    </div>
  );
}
