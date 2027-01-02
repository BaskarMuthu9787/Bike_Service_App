import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  useSuperAdminActivityQuery,
  useSuperAdminBookingsQuery,
  useSuperAdminOverviewQuery,
  useSuperAdminShopsQuery,
  useSuperAdminUsersQuery,
} from "../../app/api";
import StatusBadge from "../../components/StatusBadge";
import {
  Button,
  Card,
  EmptyState,
  Field,
  FilterChips,
  LoadingState,
  PageHeader,
  PageSection,
} from "../../components/ui";
import type { SuperAdminBookingRow } from "../../types";

type Tab = "overview" | "activity" | "bookings" | "users" | "shops";

const USER_ROLE_CHIPS = [
  { key: "", label: "All roles" },
  { key: "customer", label: "Customers" },
  { key: "mechanic", label: "Mechanics" },
  { key: "shop_owner", label: "Shop owners" },
  { key: "car_showroom", label: "Car showrooms" },
  { key: "admin", label: "Admins" },
] as const;

const BOOKING_OUTCOME_CHIPS = [
  { key: "", label: "All statuses" },
  { key: "requested", label: "Requested" },
  { key: "in_service", label: "In service" },
  { key: "payment_pending", label: "Payment pending" },
  { key: "closed", label: "Closed" },
  { key: "cancelled", label: "Cancelled" },
  { key: "rejected", label: "Rejected" },
] as const;

function formatWhen(iso: string) {
  try {
    return new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
  } catch {
    return iso;
  }
}

export default function SuperAdminDashboard() {
  const [tab, setTab] = useState<Tab>("overview");
  const [userRole, setUserRole] = useState("");
  const [bookingStatus, setBookingStatus] = useState("");
  const [bookingSearch, setBookingSearch] = useState("");

  const { data: overview, isLoading, isError, refetch } = useSuperAdminOverviewQuery(undefined, {
    pollingInterval: 60000,
  });
  const { data: activity } = useSuperAdminActivityQuery({ limit: 60 }, { skip: tab !== "activity" && tab !== "overview" });
  const { data: usersData, isLoading: usersLoading } = useSuperAdminUsersQuery(
    { role: userRole || undefined, limit: 150 },
    { skip: tab !== "users" },
  );
  const { data: shopsData } = useSuperAdminShopsQuery(undefined, { skip: tab !== "shops" });
  const { data: bookingsData, isLoading: bookingsLoading } = useSuperAdminBookingsQuery(
    { status: bookingStatus || undefined, q: bookingSearch || undefined, limit: 120 },
    { skip: tab !== "bookings" },
  );

  const recentEvents = useMemo(() => activity?.events?.slice(0, 12) ?? [], [activity]);

  if (isLoading) return <LoadingState label="Loading platform overview" />;
  if (isError || !overview) {
    return (
      <EmptyState
        title="Super admin dashboard unavailable"
        description="Ensure you are logged in as super admin and migrations are applied."
        action={
          <Button type="button" onClick={() => refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className="page-stack">
      <PageHeader
        title="Super admin — platform monitor"
        subtitle="End-to-end visibility: customers, mechanics, shops, bookings, and lifecycle updates"
        actions={
          <Button type="button" variant="secondary" className="text-sm" onClick={() => refetch()}>
            Refresh
          </Button>
        }
      />

      <nav className="flex flex-wrap gap-2" aria-label="Super admin sections">
        {(
          [
            ["overview", "Overview"],
            ["activity", "Live activity"],
            ["bookings", "Bookings"],
            ["users", "Users"],
            ["shops", "Shops"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
              tab === key
                ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                : "border-[var(--color-border)] bg-[var(--color-surface)]"
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Kpi label="Total users" value={overview.total_users} />
            <Kpi label="Customers" value={overview.total_customers} />
            <Kpi label="Mechanics" value={overview.total_mechanics} />
            <Kpi label="Shops" value={overview.total_shops} />
            <Kpi label="Bikes registered" value={overview.total_bikes} />
            <Kpi label="Cars registered" value={overview.total_cars} />
            <Kpi label="Active bookings" value={overview.active_bookings} highlight />
            <Kpi label="Completed (7d)" value={overview.completed_week} />
            <Kpi label="Lost / cancelled (7d)" value={overview.lost_week} alert={overview.lost_week > 0} />
            <Kpi
              label="Revenue (total)"
              value={`₹${Number(overview.revenue_total).toLocaleString("en-IN")}`}
            />
            <Kpi label="Bookings today" value={overview.bookings_today} />
            <Kpi label="Pending mechanics" value={overview.pending_mechanic_approvals} />
            <Kpi label="Pending shops" value={overview.pending_shop_approvals} />
          </div>

          <PageSection title="Booking status mix">
            <ul className="grid sm:grid-cols-2 gap-2 text-sm">
              {overview.status_breakdown.map((s) => (
                <li key={s.status} className="flex justify-between gap-2 ui-card px-3 py-2">
                  <StatusBadge status={s.status} />
                  <span className="font-semibold">{s.count}</span>
                </li>
              ))}
            </ul>
          </PageSection>

          <PageSection title="Recent platform activity">
            {recentEvents.length === 0 ? (
              <p className="text-sm opacity-70">No events yet.</p>
            ) : (
              <ActivityTable events={recentEvents} compact />
            )}
            <button
              type="button"
              className="text-sm text-[var(--color-leaf)] font-semibold mt-2 cursor-pointer"
              onClick={() => setTab("activity")}
            >
              View all activity →
            </button>
          </PageSection>
        </>
      )}

      {tab === "activity" && (
        <PageSection title="Lifecycle feed — requests, updates, completion, loss">
          <p className="text-sm opacity-70 mb-3">
            Every status change and new booking request across the platform (newest first).
          </p>
          {activity?.events?.length ? (
            <ActivityTable events={activity.events} />
          ) : (
            <LoadingState label="Loading activity" />
          )}
        </PageSection>
      )}

      {tab === "bookings" && (
        <PageSection title="All service bookings">
          <div className="flex flex-col sm:flex-row gap-3 mb-4">
            <Field
              label="Search"
              value={bookingSearch}
              onChange={(e) => setBookingSearch(e.target.value)}
              placeholder="Booking #, email, phone"
              className="flex-1"
            />
          </div>
          <FilterChips
            options={[...BOOKING_OUTCOME_CHIPS]}
            value={bookingStatus}
            onChange={setBookingStatus}
          />
          {bookingsLoading ? (
            <LoadingState label="Loading bookings" />
          ) : (
            <BookingsTable rows={bookingsData?.bookings ?? []} />
          )}
        </PageSection>
      )}

      {tab === "users" && (
        <PageSection title="User directory">
          <FilterChips options={[...USER_ROLE_CHIPS]} value={userRole} onChange={setUserRole} />
          {usersLoading ? (
            <LoadingState label="Loading users" />
          ) : (
            <UsersTable rows={usersData?.users ?? []} />
          )}
        </PageSection>
      )}

      {tab === "shops" && (
        <PageSection title="Spare-part shops">
          <ShopsTable rows={shopsData?.shops ?? []} />
        </PageSection>
      )}
    </div>
  );
}

function Kpi({
  label,
  value,
  highlight,
  alert,
}: {
  label: string;
  value: string | number;
  highlight?: boolean;
  alert?: boolean;
}) {
  return (
    <Card
      className={`p-4 ${highlight ? "ring-2 ring-[var(--color-leaf)]/40" : ""} ${
        alert ? "border-[var(--color-amber)]" : ""
      }`}
    >
      <p className="text-xs opacity-60">{label}</p>
      <p className="font-display text-2xl font-bold text-[var(--color-forest)]">{value}</p>
    </Card>
  );
}

function ActivityTable({
  events,
  compact,
}: {
  events: {
    kind: string;
    at: string;
    booking_number: string;
    booking_id: number;
    customer: string | null;
    mechanic: string | null;
    from_status: string | null;
    to_status: string;
    changed_by: string | null;
    note: string;
  }[];
  compact?: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="ui-table w-full text-sm">
        <thead>
          <tr>
            <th>When</th>
            <th>Event</th>
            <th>Booking</th>
            <th>Customer</th>
            {!compact && <th>Mechanic</th>}
            <th>Status</th>
            {!compact && <th>By / note</th>}
          </tr>
        </thead>
        <tbody>
          {events.map((e, i) => (
            <tr key={`${e.booking_id}-${e.at}-${i}`}>
              <td className="whitespace-nowrap text-xs">{formatWhen(e.at)}</td>
              <td className="text-xs capitalize">{e.kind.replace("_", " ")}</td>
              <td>
                <Link to={`/bookings/${e.booking_id}`} className="font-mono text-xs text-[var(--color-leaf)]">
                  {e.booking_number}
                </Link>
              </td>
              <td className="text-xs">{e.customer}</td>
              {!compact && <td className="text-xs">{e.mechanic || "—"}</td>}
              <td className="text-xs">
                {e.from_status ? (
                  <>
                    <StatusBadge status={e.from_status} /> → <StatusBadge status={e.to_status} />
                  </>
                ) : (
                  <StatusBadge status={e.to_status} />
                )}
              </td>
              {!compact && (
                <td className="text-xs max-w-[12rem] truncate">
                  {e.changed_by}
                  {e.note ? ` · ${e.note}` : ""}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function BookingsTable({ rows }: { rows: SuperAdminBookingRow[] }) {
  if (!rows.length) return <EmptyState title="No bookings match" />;
  return (
    <div className="overflow-x-auto mt-3">
      <table className="ui-table w-full text-sm">
        <thead>
          <tr>
            <th>Booking</th>
            <th>Outcome</th>
            <th>Customer</th>
            <th>Mechanic</th>
            <th>Raised</th>
            <th>Last update</th>
            <th>Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((b) => (
            <tr key={b.id}>
              <td>
                <Link to={`/bookings/${b.id}`} className="font-mono text-xs text-[var(--color-leaf)]">
                  {b.booking_number}
                </Link>
                <div className="text-xs opacity-60">{b.service_type}</div>
                {b.vehicle && (
                  <div className="text-xs opacity-60">
                    {b.vertical === "car" ? "Car" : "Bike"}: {b.vehicle}
                  </div>
                )}
              </td>
              <td>
                <OutcomeBadge outcome={b.outcome} status={b.status} />
              </td>
              <td className="text-xs">
                <div>{b.customer_name}</div>
                <div className="opacity-60">{b.customer}</div>
              </td>
              <td className="text-xs">{b.mechanic || "—"}</td>
              <td className="text-xs whitespace-nowrap">{formatWhen(b.created_at)}</td>
              <td className="text-xs whitespace-nowrap">
                {b.last_update ? formatWhen(b.last_update.at) : formatWhen(b.updated_at)}
              </td>
              <td className="text-xs">₹{Number(b.total_amount).toLocaleString("en-IN")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function OutcomeBadge({ outcome, status }: { outcome: string; status: string }) {
  const cls =
    outcome === "completed"
      ? "bg-green-100 text-green-800"
      : outcome === "lost"
        ? "bg-red-100 text-red-800"
        : "bg-slate-100 text-slate-700";
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-bold uppercase ${cls}`}>
      {outcome === "in_progress" ? status.replace(/_/g, " ") : outcome}
    </span>
  );
}

function UsersTable({
  rows,
}: {
  rows: {
    id: number;
    full_name: string;
    email: string | null;
    phone: string | null;
    role: string;
    city: string;
    created_at: string;
    extra: Record<string, unknown>;
  }[];
}) {
  if (!rows.length) return <EmptyState title="No users" />;
  return (
    <div className="overflow-x-auto mt-3">
      <table className="ui-table w-full text-sm">
        <thead>
          <tr>
            <th>Name</th>
            <th>Role</th>
            <th>Contact</th>
            <th>City</th>
            <th>Joined</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((u) => (
            <tr key={u.id}>
              <td className="font-medium">{u.full_name}</td>
              <td className="text-xs capitalize">{u.role.replace("_", " ")}</td>
              <td className="text-xs">{u.email || u.phone}</td>
              <td className="text-xs">{u.city}</td>
              <td className="text-xs whitespace-nowrap">{formatWhen(u.created_at)}</td>
              <td className="text-xs opacity-80">
                {u.role === "mechanic" && u.extra.approval_status
                  ? `Approval: ${String(u.extra.approval_status)}`
                  : null}
                {u.role === "shop_owner" && u.extra.shop_name
                  ? `${String(u.extra.shop_name)} (${String(u.extra.approval_status || "")})`
                  : null}
                {u.role === "customer" && u.extra.bikes_count != null
                  ? `${String(u.extra.bikes_count)} bike(s), ${String(u.extra.cars_count ?? 0)} car(s)`
                  : null}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ShopsTable({
  rows,
}: {
  rows: {
    id: number;
    name: string;
    city: string;
    stock_lines: number;
    sales_count: number;
    owner: { full_name: string; email: string | null; approval_status: string } | null;
  }[];
}) {
  if (!rows.length) return <EmptyState title="No shops" />;
  return (
    <div className="overflow-x-auto">
      <table className="ui-table w-full text-sm">
        <thead>
          <tr>
            <th>Shop</th>
            <th>City</th>
            <th>Owner</th>
            <th>Approval</th>
            <th>Stock lines</th>
            <th>Sales</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s) => (
            <tr key={s.id}>
              <td className="font-medium">{s.name}</td>
              <td>{s.city}</td>
              <td className="text-xs">
                {s.owner ? (
                  <>
                    <div>{s.owner.full_name}</div>
                    <div className="opacity-60">{s.owner.email}</div>
                  </>
                ) : (
                  "—"
                )}
              </td>
              <td className="text-xs capitalize">{s.owner?.approval_status || "—"}</td>
              <td>{s.stock_lines}</td>
              <td>{s.sales_count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
