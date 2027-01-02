import { Link } from "react-router-dom";
import {
  useAdminAnalyticsQuery,
  useAdminKpisQuery,
  useAdminMechanicsQuery,
  useApproveMechanicMutation,
  useDecideVehicleRequestMutation,
  useGetBookingsQuery,
  usePlatformShopInventoryQuery,
} from "../../app/api";
import { useSnackbar } from "notistack";
import { useMemo, useState } from "react";
import { useExportBookingsCsv } from "./exportBookings";
import StatusBadge from "../../components/StatusBadge";
import {
  Button,
  ButtonLink,
  Card,
  EmptyState,
  LoadingState,
  PageHeader,
} from "../../components/ui";

export default function AdminDashboard() {
  const { data: kpis, isLoading, isError, refetch, isFetching } = useAdminKpisQuery();
  const { data: analytics, isLoading: analyticsLoading } = useAdminAnalyticsQuery();
  const exportCsv = useExportBookingsCsv();
  const [exporting, setExporting] = useState(false);

  if (isLoading) return <LoadingState label="Loading admin KPIs" />;
  if (isError || !kpis) {
    return (
      <EmptyState
        title="Could not load dashboard"
        description="Check that the API is running, then retry."
        action={
          <Button type="button" onClick={() => refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  const k = kpis as {
    bookings_today: number;
    active_bookings: number;
    revenue_total: number;
    pending_mechanic_approvals: number;
    pending_showroom_approvals?: number;
    total_customers: number;
    total_mechanics: number;
    revenue_week: number;
    avg_rating: number;
    open_disputes?: number;
    open_refunds?: number;
    status_breakdown?: { status: string; count: number }[];
  };

  const maxStatus = Math.max(1, ...(k.status_breakdown || []).map((s) => s.count));

  return (
    <div className="space-y-8">
      <PageHeader
        title="Admin dashboard"
        subtitle={`Operations overview${isFetching ? " · refreshing…" : ""}`}
        actions={
          <>
            <ButtonLink to="/admin/mechanics" variant="secondary" className="text-sm">
              Approvals {k.pending_mechanic_approvals > 0 ? `(${k.pending_mechanic_approvals})` : ""}
            </ButtonLink>
            <Button
              type="button"
              disabled={exporting}
              onClick={async () => {
                setExporting(true);
                try {
                  await exportCsv();
                } finally {
                  setExporting(false);
                }
              }}
            >
              {exporting ? "Exporting…" : "Export CSV"}
            </Button>
          </>
        }
      />

      {k.pending_mechanic_approvals > 0 && (
        <Card className="p-4 border-[var(--color-amber)]/50 bg-[var(--color-amber)]/10 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-sm">Action needed</p>
            <p className="text-xs opacity-70">
              {k.pending_mechanic_approvals} mechanic{k.pending_mechanic_approvals === 1 ? "" : "s"}{" "}
              awaiting approval
            </p>
          </div>
          <ButtonLink to="/admin/mechanics" variant="amber" className="text-sm">
            Review now
          </ButtonLink>
        </Card>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Kpi
          label="Bookings today"
          value={k.bookings_today}
          to="/bookings"
          hint="Tap to open bookings"
        />
        <Kpi label="Active bookings" value={k.active_bookings} to="/bookings" />
        <Kpi label="Revenue (total)" value={`₹${Number(k.revenue_total).toLocaleString("en-IN")}`} />
        <Kpi
          label="Pending approvals"
          value={k.pending_mechanic_approvals}
          to="/admin/mechanics"
          alert={k.pending_mechanic_approvals > 0}
        />
        <Kpi
          label="Showrooms to approve"
          value={k.pending_showroom_approvals ?? 0}
          to="/admin/showrooms"
          alert={(k.pending_showroom_approvals ?? 0) > 0}
        />
        <Kpi
          label="Payment disputes"
          value={k.open_disputes ?? 0}
          to="/admin/disputes"
          alert={(k.open_disputes ?? 0) > 0}
        />
        <Kpi
          label="Open refunds"
          value={k.open_refunds ?? 0}
          to="/admin/disputes"
          alert={(k.open_refunds ?? 0) > 0}
        />
        <Kpi label="Customers" value={k.total_customers} />
        <Kpi label="Mechanics" value={k.total_mechanics} to="/admin/mechanics" />
        <Kpi label="Week revenue" value={`₹${Number(k.revenue_week).toLocaleString("en-IN")}`} />
        <Kpi label="Avg rating" value={Number(k.avg_rating).toFixed(1)} />
      </div>

      <PlatformShopInventorySection />

      <section>
        <h2 className="font-display text-xl font-semibold mb-3">Booking status mix</h2>
        {(k.status_breakdown || []).length === 0 ? (
          <p className="text-sm opacity-60">No status data yet.</p>
        ) : (
          <div className="space-y-2">
            {(k.status_breakdown || []).map((s) => (
              <div key={s.status} className="flex items-center gap-3 text-sm">
                <span className="w-36 capitalize opacity-70 shrink-0">
                  {s.status.replace(/_/g, " ")}
                </span>
                <div className="flex-1 h-2 rounded-full bg-black/5 dark:bg-white/10 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--color-forest)]"
                    style={{ width: `${(s.count / maxStatus) * 100}%` }}
                  />
                </div>
                <strong className="w-8 text-right">{s.count}</strong>
              </div>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-xl font-semibold">Top mechanics</h2>
          <ButtonLink to="/admin/mechanics" variant="ghost" className="text-sm">
            Manage →
          </ButtonLink>
        </div>
        {analyticsLoading ? (
          <LoadingState label="Loading analytics" />
        ) : !analytics?.top_mechanics?.length ? (
          <EmptyState title="No mechanic analytics yet" />
        ) : (
          <>
            <ul className="md:hidden space-y-3">
              {analytics.top_mechanics.map((m) => (
                <li key={m.id} className="ui-card p-4 text-sm">
                  <p className="font-semibold">
                    {m.user__first_name} {m.user__last_name}
                  </p>
                  <p className="opacity-60 mt-1">
                    {m.jobs_completed} jobs · ★ {m.rating_avg} · ₹{m.total_earnings}
                  </p>
                </li>
              ))}
            </ul>
            <Card className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Top mechanics</caption>
                <thead className="border-b border-[var(--color-border)] text-left opacity-50">
                  <tr>
                    <th scope="col" className="px-4 py-3">Name</th>
                    <th scope="col" className="px-4 py-3">Jobs</th>
                    <th scope="col" className="px-4 py-3">Rating</th>
                    <th scope="col" className="px-4 py-3">Earnings</th>
                  </tr>
                </thead>
                <tbody>
                  {analytics.top_mechanics.map((m) => (
                    <tr key={m.id} className="border-b border-[var(--color-border)]">
                      <td className="px-4 py-3">
                        {m.user__first_name} {m.user__last_name}
                      </td>
                      <td className="px-4 py-3">{m.jobs_completed}</td>
                      <td className="px-4 py-3">{m.rating_avg}</td>
                      <td className="px-4 py-3">₹{m.total_earnings}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          </>
        )}
      </section>

      <AdminBookingsPreview />
    </div>
  );
}

function AdminBookingsPreview() {
  const { data: bookings = [], isLoading } = useGetBookingsQuery();
  const recent = bookings.slice(0, 5);
  return (
    <section>
      <div className="flex items-center justify-between mb-3">
        <h2 className="font-display text-xl font-semibold">Recent bookings</h2>
        <Link to="/bookings" className="text-sm font-semibold text-[var(--color-leaf)] no-underline">
          View all →
        </Link>
      </div>
      {isLoading ? (
        <LoadingState />
      ) : recent.length === 0 ? (
        <EmptyState title="No bookings yet" />
      ) : (
        <ul className="space-y-2">
          {recent.map((b) => (
            <li key={b.id}>
              <Link
                to={`/bookings/${b.id}`}
                className="ui-card p-3 flex flex-wrap items-center justify-between gap-2 no-underline text-[var(--color-ink)]"
              >
                <div>
                  <p className="font-semibold text-sm">{b.booking_number}</p>
                  <p className="text-xs opacity-55 capitalize">
                    {b.service_type.replace(/_/g, " ")}
                  </p>
                </div>
                <StatusBadge status={b.status} />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AdminMechanicsPage() {
  const { data: mechanics = [], isLoading, refetch, isError } = useAdminMechanicsQuery();
  const [approve, { isLoading: mutating }] = useApproveMechanicMutation();
  const [decideVehicle, { isLoading: decidingVehicle }] = useDecideVehicleRequestMutation();
  const { enqueueSnackbar } = useSnackbar();
  const exportCsv = useExportBookingsCsv();
  const [exporting, setExporting] = useState(false);
  const [filter, setFilter] = useState<"all" | "pending" | "approved" | "rejected">("all");
  const [search, setSearch] = useState("");
  const [rejectId, setRejectId] = useState<number | null>(null);
  const [rejectReason, setRejectReason] = useState("Incomplete documents");
  const [busyId, setBusyId] = useState<number | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return mechanics.filter((m) => {
      if (filter !== "all" && m.approval_status !== filter && !(filter === "pending" && m.requested_vehicle)) return false;
      if (!q) return true;
      const hay = `${m.user.full_name} ${m.user.email} ${m.bio}`.toLowerCase();
      return hay.includes(q);
    });
  }, [mechanics, filter, search]);

  if (isLoading) return <LoadingState label="Loading mechanics" />;
  if (isError) {
    return (
      <EmptyState
        title="Could not load mechanics"
        action={
          <Button type="button" onClick={() => refetch()}>
            Retry
          </Button>
        }
      />
    );
  }

  return (
    <div className=" space-y-4">
      <PageHeader
        title="Mechanic management"
        subtitle="Approve profiles, review bios, and filter by status"
        actions={
          <Button
            type="button"
            disabled={exporting}
            onClick={async () => {
              setExporting(true);
              try {
                await exportCsv();
              } finally {
                setExporting(false);
              }
            }}
          >
            {exporting ? "Exporting…" : "Export bookings CSV"}
          </Button>
        }
      />

      <div className="flex flex-wrap gap-2 items-center">
        <label className="sr-only" htmlFor="mech-search">
          Search mechanics
        </label>
        <input
          id="mech-search"
          className="ui-field max-w-xs"
          placeholder="Search name or email…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {(["all", "pending", "approved", "rejected"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer capitalize ${
              filter === f
                ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                : "bg-transparent border-[var(--color-border)]"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <EmptyState title="No mechanics match" description="Try another filter or search." />
      ) : (
        <ul className="space-y-3">
          {filtered.map((m) => (
            <li key={m.id} className="ui-card p-4 space-y-3">
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <p className="font-semibold">{m.user.full_name}</p>
                  <p className="text-sm opacity-60">
                    {m.user.email} · {m.experience_years} yrs · ★ {m.rating_avg}
                  </p>
                  {m.bio && <p className="text-sm mt-2 opacity-75">{m.bio}</p>}
                  {m.specialties?.length > 0 && (
                    <p className="text-xs mt-1 opacity-55">
                      Specialties: {m.specialties.join(", ")}
                    </p>
                  )}
                  <p className="m-0 mt-1 text-sm">
                    Repairs: {[m.serves_bike !== false && "bikes", m.serves_car && "cars"].filter(Boolean).join(" and ")}
                  </p>
                  {m.requested_vehicle && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[var(--color-amber)]/15 p-2 text-sm">
                      <span className="font-semibold">Wants to repair {m.requested_vehicle}s too</span>
                      {[true, false].map((yes) => (
                        <Button
                          key={String(yes)}
                          type="button"
                          variant={yes ? "primary" : "secondary"}
                          className="text-xs"
                          disabled={decidingVehicle}
                          onClick={async () => {
                            try {
                              await decideVehicle({ id: m.id, approve: yes }).unwrap();
                              enqueueSnackbar(yes ? "Approved" : "Not approved", { variant: "success" });
                              refetch();
                            } catch {
                              enqueueSnackbar("Could not save", { variant: "error" });
                            }
                          }}
                        >
                          {yes ? "Allow" : "Do not allow"}
                        </Button>
                      ))}
                    </div>
                  )}
                  <p className="text-xs mt-2 capitalize font-semibold">
                    Status: {m.approval_status}
                    {m.is_online ? " · Online" : " · Offline"}
                  </p>
                </div>
                {m.approval_status === "pending" && (
                  <div className="flex flex-col gap-2 min-w-[140px]">
                    <Button
                      disabled={mutating && busyId === m.id}
                      className="!bg-emerald-700"
                      onClick={async () => {
                        if (!window.confirm(`Approve ${m.user.full_name}?`)) return;
                        setBusyId(m.id);
                        try {
                          await approve({ id: m.id, approve: true }).unwrap();
                          enqueueSnackbar("Approved", { variant: "success" });
                          refetch();
                        } catch {
                          enqueueSnackbar("Approve failed", { variant: "error" });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      Approve
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => {
                        setRejectId(m.id);
                        setRejectReason("Incomplete documents");
                      }}
                    >
                      Reject
                    </Button>
                  </div>
                )}
              </div>

              {rejectId === m.id && (
                <div className="rounded-lg border border-[var(--color-border)] p-3 space-y-2 bg-black/[0.02] dark:bg-white/[0.03]">
                  <label className="block text-sm space-y-1">
                    <span className="font-medium">Rejection reason</span>
                    <input
                      className="ui-field"
                      value={rejectReason}
                      onChange={(e) => setRejectReason(e.target.value)}
                    />
                  </label>
                  <div className="flex gap-2">
                    <Button
                      variant="danger"
                      disabled={!rejectReason.trim() || (mutating && busyId === m.id)}
                      onClick={async () => {
                        setBusyId(m.id);
                        try {
                          await approve({
                            id: m.id,
                            approve: false,
                            reason: rejectReason.trim(),
                          }).unwrap();
                          enqueueSnackbar("Rejected", { variant: "info" });
                          setRejectId(null);
                          refetch();
                        } catch {
                          enqueueSnackbar("Reject failed", { variant: "error" });
                        } finally {
                          setBusyId(null);
                        }
                      }}
                    >
                      Confirm reject
                    </Button>
                    <Button variant="secondary" onClick={() => setRejectId(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PlatformShopInventorySection() {
  const { data: rows = [], isLoading } = usePlatformShopInventoryQuery({ limit: 50 });
  return (
    <section>
      <h2 className="font-display text-xl font-semibold mb-2">Shop SKU catalogs (all shops)</h2>
      <p className="text-sm opacity-60 mb-3">
        Rows imported by shop owners via CSV/Excel. Each shop only sees their own data in the shop portal.
      </p>
      {isLoading ? (
        <LoadingState label="Loading shop inventory" />
      ) : rows.length === 0 ? (
        <EmptyState title="No imported SKU lines yet" />
      ) : (
        <div className="overflow-x-auto">
          <table className="ui-table w-full text-sm">
            <thead>
              <tr>
                <th>Shop</th>
                <th>SKU</th>
                <th>Name</th>
                <th>Price</th>
                <th>Qty</th>
                <th>Unit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="text-xs">{r.shop_name}</td>
                  <td className="font-mono text-xs">{r.sku}</td>
                  <td>{r.name}</td>
                  <td>₹{Number(r.price).toLocaleString("en-IN")}</td>
                  <td>{r.quantity}</td>
                  <td>{r.unit}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function Kpi({
  label,
  value,
  to,
  hint,
  alert,
}: {
  label: string;
  value: string | number;
  to?: string;
  hint?: string;
  alert?: boolean;
}) {
  const body = (
    <>
      <p className="text-xs opacity-50">{label}</p>
      <p className="font-display text-2xl font-bold mt-1">{value}</p>
      {hint && <p className="text-xs opacity-45 mt-1">{hint}</p>}
    </>
  );
  const className = `rounded-xl border p-4 block no-underline text-[var(--color-ink)] ${
    alert
      ? "border-[var(--color-amber)] bg-[var(--color-amber)]/10"
      : "border-[var(--color-border)] bg-[var(--color-surface)]"
  } ${to ? "hover:border-[var(--color-leaf)] transition" : ""}`;

  if (to) {
    return (
      <Link to={to} className={className}>
        {body}
      </Link>
    );
  }
  return <div className={className}>{body}</div>;
}
