import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAppSelector } from "../../hooks/redux";
import { useSnackbar } from "notistack";
import {
  useGetShopMeQuery,
  useUpdateShopMeMutation,
  useShopOnboardMutation,
  useShopStockQuery,
  useUpdateShopStockMutation,
  useAddShopInventoryItemMutation,
  useShopDiscountsQuery,
  useCreateShopDiscountMutation,
  useDeleteShopDiscountMutation,
  useShopSalesQuery,
  useCreateShopSaleMutation,
  useUpdateShopSalePaymentMutation,
  useVoidShopSaleMutation,
  useShopMechanicLookupQuery,
  useShopMechanicStatsQuery,
  useShopInventoryQuery,
  useShopInventoryImportsQuery,
  useShopInventoryImportQuery,
  useUploadShopInventoryMutation,
  useSubmitShopInventoryImportMutation,
  useCancelShopInventoryImportMutation,
  useUpdateShopInventoryItemMutation,
} from "../../app/api";
import type {
  ShopInventoryImportResult,
  ShopInventoryPreviewRow,
  ShopOwnerProfile,
  ShopPaymentMethod,
  ShopSale,
  ShopSaleType,
} from "../../types";

function formatSaleBuyerLabel(sale: ShopSale): string {
  if (sale.sale_type === "walk_in") {
    const phone = sale.customer_phone ? ` · ${sale.customer_phone}` : "";
    return `Walk-in: ${sale.buyer_name}${phone}`;
  }
  return sale.buyer_name || sale.mechanic_name || "Mechanic";
}

const LOW_STOCK_THRESHOLD = 5;

function formatOverviewCurrency(amount: number): string {
  return `₹${amount.toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;
}

function shopApprovalBadgeClass(status: string): string {
  switch (status) {
    case "approved":
      return "bg-[var(--color-forest)]/15 text-[var(--color-forest)] border-[var(--color-forest)]/30";
    case "pending":
      return "bg-[var(--color-amber)]/15 text-[var(--color-ink)] border-[var(--color-amber)]/40";
    case "rejected":
      return "bg-red-100 text-red-800 border-red-200";
    default:
      return "bg-[var(--color-surface-muted)] text-muted border-[var(--color-border)]";
  }
}

function formatShopAddress(shop: ShopOwnerProfile["shop"]): string {
  const parts = [shop.address_line, shop.city, shop.pincode].filter(Boolean);
  return parts.join(", ") || "—";
}

const SHOP_PAYMENT_METHODS: { id: ShopPaymentMethod; label: string }[] = [
  { id: "cash", label: "Cash" },
  { id: "gpay", label: "GPay" },
  { id: "phonepe", label: "PhonePe" },
  { id: "paytm", label: "Paytm" },
  { id: "card", label: "Card" },
  { id: "account", label: "On account" },
];

const SHOP_PAY_NOW_METHODS = SHOP_PAYMENT_METHODS.filter((m) => m.id !== "account");

function formatPaymentMethodLabel(method: string | null | undefined): string {
  if (!method) return "";
  return SHOP_PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

function PaymentMethodPicker({
  value,
  onChange,
  includeAccount = false,
}: {
  value: ShopPaymentMethod | "";
  onChange: (method: ShopPaymentMethod) => void;
  includeAccount?: boolean;
}) {
  const methods = includeAccount ? SHOP_PAYMENT_METHODS : SHOP_PAY_NOW_METHODS;
  return (
    <div className="flex flex-wrap gap-2">
      {methods.map((method) => (
        <button
          key={method.id}
          type="button"
          onClick={() => onChange(method.id)}
          className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
            value === method.id
              ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
              : "border-[var(--color-border)]"
          }`}
        >
          {method.label}
        </button>
      ))}
    </div>
  );
}

function resolveMediaUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  if (path.startsWith("http://") || path.startsWith("https://")) return path;
  const apiBase = import.meta.env.VITE_API_URL || "/api/v1";
  if (apiBase.startsWith("http")) {
    const origin = apiBase.replace(/\/api\/v1\/?$/, "");
    return `${origin}${path.startsWith("/") ? path : `/${path}`}`;
  }
  return path.startsWith("/") ? path : `/${path}`;
}

function importFileKind(imp: ShopInventoryImportResult): "image" | "pdf" | "spreadsheet" | "other" {
  const st = imp.source_type;
  if (st === "pdf") return "pdf";
  if (st === "image") return "image";
  if (st === "csv" || st === "xlsx") return "spreadsheet";
  const name = imp.original_filename?.toLowerCase() || "";
  if (/\.(jpe?g|png|webp|gif)$/.test(name)) return "image";
  if (name.endsWith(".pdf")) return "pdf";
  if (/\.(csv|xlsx?|xlsm)$/.test(name)) return "spreadsheet";
  return "other";
}

async function downloadImportFile(
  imp: ShopInventoryImportResult,
  access: string | null,
): Promise<boolean> {
  const url = resolveMediaUrl(imp.source_file_url);
  if (!url) return false;
  const res = await fetch(url, {
    headers: access ? { Authorization: `Bearer ${access}` } : {},
  });
  if (!res.ok) return false;
  const blob = await res.blob();
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = imp.original_filename || "upload";
  a.click();
  URL.revokeObjectURL(blobUrl);
  return true;
}
import {
  Button,
  Card,
  EmptyState,
  Field,
  LoadingState,
  PageHeader,
  PageSection,
} from "../../components/ui";

const TAB_KEYS = ["overview", "stock", "discounts", "sales"] as const;
type Tab = (typeof TAB_KEYS)[number];

function tabFromQuery(raw: string | null): Tab {
  if (raw && (TAB_KEYS as readonly string[]).includes(raw)) return raw as Tab;
  return "overview";
}

export default function ShopOwnerPortal() {
  const { data: profile, isLoading, error, refetch } = useGetShopMeQuery();
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = tabFromQuery(searchParams.get("tab"));
  const setTab = (next: Tab) => setSearchParams({ tab: next }, { replace: true });
  const { enqueueSnackbar } = useSnackbar();

  useEffect(() => {
    const approved = profile?.approval_status === "approved";
    if (!approved && (tab === "discounts" || tab === "sales")) {
      setSearchParams({ tab: "stock" }, { replace: true });
    }
  }, [profile?.approval_status, tab, setSearchParams]);

  if (isLoading) return <LoadingState label="Loading shop profile" />;

  const errStatus = (error as { status?: number })?.status;
  const errCode = (error as { data?: { code?: string } })?.data?.code;

  if (error && errStatus === 404) {
    return <OnboardForm onDone={() => refetch()} />;
  }

  if (error && (errStatus === 503 || errCode === "shop_tables_missing")) {
    return (
      <Card className="p-6 max-w-lg mx-auto space-y-3 text-sm">
        <p className="font-semibold text-[var(--color-forest)]">Shop portal not set up on this server</p>
        <p className="opacity-80">
          Database migrations for the shop owner feature have not been applied yet. From the{" "}
          <code className="text-xs">backend</code> folder run:
        </p>
        <pre className="text-xs bg-[var(--color-surface-muted)] p-3 rounded-lg overflow-x-auto">
          python manage.py migrate{"\n"}
          python manage.py seed_shop_owner
        </pre>
        <Button type="button" onClick={() => refetch()}>Retry</Button>
      </Card>
    );
  }

  if (error) {
    return (
      <Card className="p-6 max-w-lg mx-auto space-y-2 text-sm">
        <p className="font-semibold text-red-700">Could not load shop profile</p>
        <p className="opacity-80">Please try again or sign out and log back in.</p>
        <Button type="button" onClick={() => refetch()}>Retry</Button>
      </Card>
    );
  }

  if (!profile) return <LoadingState label="Loading shop profile" />;

  const pending = profile.approval_status === "pending";
  const rejected = profile.approval_status === "rejected";
  const canManage = profile.approval_status === "approved";

  const navItems: { key: Tab; label: string; needsApproval?: boolean }[] = [
    { key: "overview", label: "Overview" },
    { key: "stock", label: "Stock & CSV import" },
    { key: "discounts", label: "Mechanic discounts", needsApproval: true },
    { key: "sales", label: "Record sale", needsApproval: true },
  ];

  return (
    <div className="page-stack animate-fade-up">
      <PageHeader
        title={profile.shop.name}
        subtitle={`Shop portal · ${profile.approval_status}`}
      />

      {pending && (
        <Card className="p-4 border-[var(--color-amber)]/50 bg-[var(--color-amber)]/10 text-sm space-y-2">
          <p>
            Your shop is <strong>awaiting admin approval</strong>. Open{" "}
            <strong>Stock &amp; CSV import</strong> below to see the upload workflow (enabled after
            approval).
          </p>
          <p className="text-xs opacity-80">
            Demo (pre-approved): <code className="text-xs">shop@demo.com</code> /{" "}
            <code className="text-xs">Shop@123</code> — or run{" "}
            <code className="text-xs">python manage.py seed_shop_owner</code> on the backend.
          </p>
        </Card>
      )}
      {rejected && (
        <Card className="p-4 border-red-300 text-sm">
          Application rejected: {profile.rejection_reason || "Contact support."}
        </Card>
      )}

      {!rejected && (
        <>
          <nav className="flex flex-wrap gap-2" aria-label="Shop sections">
            {navItems
              .filter((item) => !item.needsApproval || canManage)
              .map(({ key, label }) => (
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
            <OverviewTab profile={profile} canManage={canManage} onOpenStock={() => setTab("stock")} />
          )}
          {tab === "stock" && (
            <StockTab canManage={canManage} approvalStatus={profile.approval_status} />
          )}
          {canManage && tab === "discounts" && <DiscountsTab />}
          {canManage && tab === "sales" && <SalesTab />}
        </>
      )}
    </div>
  );
}

function OnboardForm({ onDone }: { onDone: () => void }) {
  const [onboard] = useShopOnboardMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [form, setForm] = useState({
    shop_name: "",
    address_line: "",
    city: "Chennai",
    pincode: "",
    phone: "",
    latitude: "13.0827",
    longitude: "80.2707",
  });

  return (
    <div className="max-w-lg page-stack">
      <PageHeader title="Set up your shop" subtitle="Submit for admin approval" />
      <Card className="p-5 space-y-3">
        <Field
          label="Shop name"
          value={form.shop_name}
          onChange={(e) => setForm({ ...form, shop_name: e.target.value })}
        />
        <Field
          label="Address"
          value={form.address_line}
          onChange={(e) => setForm({ ...form, address_line: e.target.value })}
        />
        <Field label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
        <Field label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        <div className="grid grid-cols-2 gap-3">
          <Field
            label="Latitude"
            value={form.latitude}
            onChange={(e) => setForm({ ...form, latitude: e.target.value })}
          />
          <Field
            label="Longitude"
            value={form.longitude}
            onChange={(e) => setForm({ ...form, longitude: e.target.value })}
          />
        </div>
        <Button
          type="button"
          className="w-full"
          onClick={async () => {
            try {
              await onboard(form).unwrap();
              enqueueSnackbar("Shop submitted for approval", { variant: "success" });
              onDone();
            } catch {
              enqueueSnackbar("Could not submit shop", { variant: "error" });
            }
          }}
        >
          Submit shop
        </Button>
      </Card>
    </div>
  );
}

type OverviewPanel = "sku" | "sales" | "shop";

type OverviewMetricKey =
  | "sku"
  | "stock_units"
  | "stock_value"
  | "sales"
  | "revenue"
  | "sales_week";

function OverviewTab({
  profile,
  canManage,
  onOpenStock,
}: {
  profile: ShopOwnerProfile;
  canManage: boolean;
  onOpenStock: () => void;
}) {
  const [activePanel, setActivePanel] = useState<OverviewPanel | null>(null);
  const { data: inventory = [] } = useShopInventoryQuery(undefined, { skip: !canManage });
  const { data: sales = [] } = useShopSalesQuery(undefined, { skip: !canManage });
  const [updateShop, { isLoading: savingShop }] = useUpdateShopMeMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [shopForm, setShopForm] = useState({
    name: profile.shop.name,
    address_line: profile.shop.address_line,
    city: profile.shop.city,
    pincode: profile.shop.pincode,
    phone: profile.shop.phone,
  });

  useEffect(() => {
    setShopForm({
      name: profile.shop.name,
      address_line: profile.shop.address_line,
      city: profile.shop.city,
      pincode: profile.shop.pincode,
      phone: profile.shop.phone,
    });
  }, [profile]);

  const overviewStats = useMemo(() => {
    const totalStockUnits = inventory.reduce((sum, row) => sum + row.quantity, 0);
    const stockValue = inventory.reduce(
      (sum, row) => sum + Number(row.price) * row.quantity,
      0,
    );
    const revenueTotal = sales.reduce((sum, sale) => sum + Number(sale.total), 0);
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const salesThisWeek = sales.filter(
      (sale) => new Date(sale.created_at).getTime() >= weekAgo,
    ).length;
    const lowStock = [...inventory]
      .filter((row) => row.quantity < LOW_STOCK_THRESHOLD)
      .sort((a, b) => a.quantity - b.quantity)
      .slice(0, 5);
    const recentSales = sales.slice(0, 5);
    return {
      totalStockUnits,
      stockValue,
      revenueTotal,
      salesThisWeek,
      lowStock,
      recentSales,
    };
  }, [inventory, sales]);

  const togglePanel = (panel: OverviewPanel) => {
    setActivePanel((current) => (current === panel ? null : panel));
  };

  const openMetricPanel = (panel: OverviewPanel | null) => {
    if (!panel) return;
    setActivePanel(panel);
  };

  const metricCards: {
    key: OverviewMetricKey;
    label: string;
    value: string | number;
    hint: string;
    panel?: OverviewPanel | null;
    disabled?: boolean;
  }[] = [
    {
      key: "sku",
      label: "SKUs in catalog",
      value: canManage ? inventory.length : "—",
      hint: "Saved product lines",
      panel: "sku",
      disabled: !canManage,
    },
    {
      key: "stock_units",
      label: "Stock units",
      value: canManage ? overviewStats.totalStockUnits : "—",
      hint: "Total quantity on hand",
      panel: "sku",
      disabled: !canManage,
    },
    {
      key: "stock_value",
      label: "Stock value",
      value: canManage ? formatOverviewCurrency(overviewStats.stockValue) : "—",
      hint: "Price × quantity",
      panel: "sku",
      disabled: !canManage,
    },
    {
      key: "sales",
      label: "Sales recorded",
      value: canManage ? sales.length : "—",
      hint: "All transactions",
      panel: "sales",
      disabled: !canManage,
    },
    {
      key: "revenue",
      label: "Total revenue",
      value: canManage ? formatOverviewCurrency(overviewStats.revenueTotal) : "—",
      hint: "Sum of sale totals",
      panel: "sales",
      disabled: !canManage,
    },
    {
      key: "sales_week",
      label: "Sales this week",
      value: canManage ? overviewStats.salesThisWeek : "—",
      hint: "Last 7 days",
      panel: "sales",
      disabled: !canManage,
    },
  ];

  return (
    <div className="space-y-4">
      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-xl sm:text-2xl font-bold">{profile.shop.name}</h2>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold capitalize ${shopApprovalBadgeClass(profile.approval_status)}`}
              >
                {profile.approval_status}
              </span>
            </div>
            <p className="text-sm text-muted">{formatShopAddress(profile.shop)}</p>
            <p className="text-sm text-muted">
              {profile.shop.phone ? `Phone: ${profile.shop.phone}` : "Phone not set"}
              {" · "}
              Owner: {profile.user_name}
              {" · "}
              Shop ID: {profile.shop.id}
            </p>
          </div>
          <Button type="button" variant="secondary" className="text-xs shrink-0" onClick={() => togglePanel("shop")}>
            {activePanel === "shop" ? "Hide details" : "Edit shop details"}
          </Button>
        </div>
        {profile.approval_status === "rejected" && profile.rejection_reason && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
            Rejection reason: {profile.rejection_reason}
          </p>
        )}
      </Card>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {metricCards.map(({ key, label, value, hint, panel, disabled }) => {
          const selected = panel != null && activePanel === panel;
          const clickable = !disabled && panel != null;
          return (
            <button
              key={key}
              type="button"
              disabled={disabled}
              onClick={() => openMetricPanel(panel ?? null)}
              className={`text-left rounded-xl border p-4 transition ${
                disabled
                  ? "opacity-60 cursor-not-allowed border-[var(--color-border)] bg-[var(--color-surface)]"
                  : clickable
                    ? selected
                      ? "border-[var(--color-forest)] bg-[var(--color-forest)]/5 ring-2 ring-[var(--color-forest)]/25 cursor-pointer"
                      : "border-[var(--color-border)] bg-[var(--color-surface)] hover:border-[var(--color-forest)]/40 hover:bg-[var(--color-surface-muted)] cursor-pointer"
                    : "border-[var(--color-border)] bg-[var(--color-surface)]"
              }`}
            >
              <p className="text-xs text-muted uppercase font-semibold">{label}</p>
              <p className="font-display text-2xl sm:text-3xl font-bold mt-1">{value}</p>
              <p className="text-xs text-muted mt-2">
                {disabled ? "Available after approval" : hint}
              </p>
            </button>
          );
        })}
      </div>

      {canManage && (
        <div className="grid lg:grid-cols-2 gap-4">
          <PageSection
            title="Low stock"
            description={`Items below ${LOW_STOCK_THRESHOLD} units — restock soon.`}
            actions={
              overviewStats.lowStock.length > 0 ? (
                <Button type="button" variant="ghost" className="text-xs" onClick={onOpenStock}>
                  Manage stock
                </Button>
              ) : null
            }
          >
            {overviewStats.lowStock.length === 0 ? (
              <EmptyState
                title="Stock levels look good"
                description={`No SKUs below ${LOW_STOCK_THRESHOLD} units right now.`}
              />
            ) : (
              <ul className="space-y-2">
                {overviewStats.lowStock.map((row) => (
                  <li
                    key={row.id}
                    className="ui-card p-3 flex flex-wrap items-center justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-mono text-[10px] text-muted uppercase">{row.sku}</p>
                      <p className="font-semibold truncate">{row.name}</p>
                    </div>
                    <span
                      className={`text-xs font-semibold rounded-full px-2.5 py-1 ${
                        row.quantity === 0
                          ? "bg-red-100 text-red-800"
                          : "bg-[var(--color-amber)]/20 text-[var(--color-ink)]"
                      }`}
                    >
                      {row.quantity === 0 ? "Out of stock" : `${row.quantity} left`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </PageSection>

          <PageSection
            title="Recent sales"
            description="Latest transactions at your shop."
            actions={
              sales.length > 0 ? (
                <Button type="button" variant="ghost" className="text-xs" onClick={() => togglePanel("sales")}>
                  View all
                </Button>
              ) : null
            }
          >
            {overviewStats.recentSales.length === 0 ? (
              <EmptyState title="No sales yet" description="Record a sale from the Record sale tab." />
            ) : (
              <ul className="space-y-2">
                {overviewStats.recentSales.map((sale) => (
                  <li
                    key={sale.id}
                    className="ui-card p-3 flex flex-wrap items-start justify-between gap-2 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold truncate">{formatSaleBuyerLabel(sale)}</p>
                      <p className="text-xs text-muted">
                        {sale.sale_type === "walk_in" ? "Walk-in" : "Mechanic"}
                        {" · "}
                        {new Date(sale.created_at).toLocaleString()}
                        {" · "}
                        {sale.payment_status === "paid"
                          ? `Paid${sale.payment_method ? ` · ${formatPaymentMethodLabel(sale.payment_method)}` : ""}`
                          : "Pending"}
                      </p>
                    </div>
                    <p className="font-semibold shrink-0">₹{sale.total}</p>
                  </li>
                ))}
              </ul>
            )}
          </PageSection>
        </div>
      )}

      {activePanel === "sku" && (
        <PageSection
          title="SKU catalog"
          description={`${inventory.length} saved line${inventory.length === 1 ? "" : "s"} in your private catalog.`}
          actions={
            <Button type="button" variant="ghost" className="text-xs" onClick={() => setActivePanel(null)}>
              Close
            </Button>
          }
        >
          {inventory.length === 0 ? (
            <EmptyState
              title="No SKU lines yet"
              description="Upload a CSV, Excel, PDF, or image in Stock & CSV import."
              action={
                <Button type="button" onClick={onOpenStock}>
                  Go to stock import
                </Button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="ui-table w-full text-sm">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Name</th>
                    <th>Price</th>
                    <th>Qty</th>
                    <th>Unit</th>
                  </tr>
                </thead>
                <tbody>
                  {inventory.map((row) => (
                    <tr key={row.id}>
                      <td className="font-mono text-xs">{row.sku}</td>
                      <td>{row.name}</td>
                      <td>₹{row.price}</td>
                      <td>{row.quantity}</td>
                      <td>{row.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </PageSection>
      )}

      {activePanel === "sales" && (
        <PageSection
          title="Sales history"
          description={`${sales.length} sale${sales.length === 1 ? "" : "s"} recorded (mechanics and walk-in customers).`}
          actions={
            <Button type="button" variant="ghost" className="text-xs" onClick={() => setActivePanel(null)}>
              Close
            </Button>
          }
        >
          {sales.length === 0 ? (
            <EmptyState title="No sales yet" description="Record a sale from the Record sale tab." />
          ) : (
            <ul className="space-y-3">
              {sales.map((sale) => (
                <li key={sale.id} className="ui-card p-4 text-sm space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{formatSaleBuyerLabel(sale)}</p>
                      <p className="text-xs text-muted">
                        Sale #{sale.id}
                        {sale.sale_type === "walk_in" ? " · Walk-in" : " · Mechanic"}
                        {" · "}
                        {new Date(sale.created_at).toLocaleString()}
                      </p>
                    </div>
                    <p className="font-display text-lg font-bold">₹{sale.total}</p>
                  </div>
                  <div className="grid sm:grid-cols-3 gap-2 text-xs text-muted">
                    <span>Subtotal: ₹{sale.subtotal}</span>
                    <span>Discount: ₹{sale.discount_amount}</span>
                    <span>
                      {sale.payment_status === "paid"
                        ? `Paid · ${formatPaymentMethodLabel(sale.payment_method) || "—"}`
                        : "Payment pending"}
                    </span>
                    {sale.notes ? <span>Notes: {sale.notes}</span> : null}
                  </div>
                  {sale.lines && sale.lines.length > 0 && (
                    <ul className="border-t border-[var(--color-border)] pt-2 space-y-1 text-xs">
                      {sale.lines.map((line) => (
                        <li key={line.id} className="flex justify-between gap-2">
                          <span>
                            {line.product_name} × {line.quantity}
                          </span>
                          <span>₹{line.line_total}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </PageSection>
      )}

      {activePanel === "shop" && (
        <PageSection
          title="Shop details"
          description={`Shop ID ${profile.shop.id} · Status: ${profile.approval_status}`}
          actions={
            <Button type="button" variant="ghost" className="text-xs" onClick={() => setActivePanel(null)}>
              Close
            </Button>
          }
        >
          <Card className="p-4 space-y-3">
            <div className="grid sm:grid-cols-2 gap-3 text-sm">
              <div>
                <p className="text-xs text-muted uppercase font-semibold">Owner</p>
                <p>{profile.user_name}</p>
              </div>
              <div>
                <p className="text-xs text-muted uppercase font-semibold">Coordinates</p>
                <p>{profile.shop.latitude}, {profile.shop.longitude}</p>
              </div>
            </div>

            {canManage ? (
              <>
                <Field
                  label="Shop name"
                  value={shopForm.name}
                  onChange={(e) => setShopForm({ ...shopForm, name: e.target.value })}
                />
                <Field
                  label="Address"
                  value={shopForm.address_line}
                  onChange={(e) => setShopForm({ ...shopForm, address_line: e.target.value })}
                />
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field
                    label="City"
                    value={shopForm.city}
                    onChange={(e) => setShopForm({ ...shopForm, city: e.target.value })}
                  />
                  <Field
                    label="Pincode"
                    value={shopForm.pincode}
                    onChange={(e) => setShopForm({ ...shopForm, pincode: e.target.value })}
                  />
                </div>
                <Field
                  label="Phone"
                  value={shopForm.phone}
                  onChange={(e) => setShopForm({ ...shopForm, phone: e.target.value })}
                />
                <Button
                  type="button"
                  disabled={savingShop}
                  onClick={async () => {
                    try {
                      await updateShop(shopForm).unwrap();
                      enqueueSnackbar("Shop details updated", { variant: "success" });
                    } catch {
                      enqueueSnackbar("Could not update shop details", { variant: "error" });
                    }
                  }}
                >
                  {savingShop ? "Saving…" : "Save changes"}
                </Button>
              </>
            ) : (
              <div className="grid sm:grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted uppercase font-semibold">Shop name</p>
                  <p>{profile.shop.name}</p>
                </div>
                <div>
                  <p className="text-xs text-muted uppercase font-semibold">Phone</p>
                  <p>{profile.shop.phone || "—"}</p>
                </div>
                <div className="sm:col-span-2">
                  <p className="text-xs text-muted uppercase font-semibold">Address</p>
                  <p>
                    {profile.shop.address_line}
                    {profile.shop.city ? `, ${profile.shop.city}` : ""}
                    {profile.shop.pincode ? ` ${profile.shop.pincode}` : ""}
                  </p>
                </div>
                <p className="sm:col-span-2 text-xs text-muted">
                  Editing is available after admin approval.
                </p>
              </div>
            )}
          </Card>
        </PageSection>
      )}
    </div>
  );
}

function UploadedFilesPanel({
  imports,
  selectedImportId,
  onSelectImport,
  access,
  onDownloadError,
}: {
  imports: ShopInventoryImportResult[];
  selectedImportId: number | null;
  onSelectImport: (id: number) => void;
  access: string | null;
  onDownloadError: () => void;
}) {
  const fileImports = imports.filter((imp) => imp.source_file_url);
  const selected =
    fileImports.find((imp) => imp.id === selectedImportId) ?? fileImports[0] ?? null;
  const previewUrl = selected ? resolveMediaUrl(selected.source_file_url) : null;
  const kind = selected ? importFileKind(selected) : null;

  return (
    <Card className="p-4 space-y-4 xl:sticky xl:top-4">
      <div>
        <p className="font-display text-base font-semibold">Uploaded files</p>
        <p className="text-xs text-muted mt-0.5">
          Preview and download files you have uploaded.
        </p>
      </div>

      {fileImports.length === 0 ? (
        <p className="text-sm text-muted">No uploaded files yet. Use Upload file to add one.</p>
      ) : (
        <>
          {selected && (
            <div className="space-y-3 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface-muted)]/50 p-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate" title={selected.original_filename}>
                  {selected.original_filename}
                </p>
                <p className="text-xs text-muted capitalize">
                  {selected.source_type || "file"} · {selected.status.replace("_", " ")}
                </p>
                <p className="text-xs text-muted">
                  {new Date(selected.created_at).toLocaleString()}
                  {selected.rows_imported > 0 ? ` · ${selected.rows_imported} rows saved` : ""}
                </p>
              </div>

              <div className="rounded-md border border-[var(--color-border)] bg-[var(--color-surface)] overflow-hidden min-h-[8rem] flex items-center justify-center">
                {previewUrl && kind === "image" ? (
                  <img
                    src={previewUrl}
                    alt={selected.original_filename}
                    className="max-h-48 w-full object-contain"
                  />
                ) : previewUrl && kind === "pdf" ? (
                  <iframe
                    src={previewUrl}
                    title={selected.original_filename}
                    className="w-full h-48 border-0"
                  />
                ) : (
                  <div className="p-6 text-center text-sm text-muted">
                    <p className="font-semibold text-[var(--color-ink)] mb-1">
                      {kind === "spreadsheet" ? "Spreadsheet file" : "Document file"}
                    </p>
                    <p className="text-xs">Preview not available — download to open locally.</p>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  className="text-sm flex-1"
                  onClick={async () => {
                    const ok = await downloadImportFile(selected, access);
                    if (!ok) onDownloadError();
                  }}
                >
                  Download
                </Button>
                {previewUrl && (
                  <Button
                    type="button"
                    variant="secondary"
                    className="text-sm"
                    onClick={() => window.open(previewUrl, "_blank", "noopener,noreferrer")}
                  >
                    Open
                  </Button>
                )}
              </div>
            </div>
          )}

          <div className="space-y-1">
            <p className="text-xs font-semibold text-muted uppercase tracking-wide">Recent uploads</p>
            <ul className="space-y-1 max-h-56 overflow-y-auto">
              {fileImports.map((imp) => (
                <li key={imp.id}>
                  <button
                    type="button"
                    onClick={() => onSelectImport(imp.id)}
                    className={`w-full text-left rounded-lg px-3 py-2 text-xs border transition ${
                      imp.id === selected?.id
                        ? "border-[var(--color-forest)] bg-[var(--color-forest)]/5"
                        : "border-transparent hover:bg-[var(--color-surface-muted)]"
                    }`}
                  >
                    <p className="font-medium truncate">{imp.original_filename}</p>
                    <p className="text-muted capitalize">
                      {imp.source_type || "file"} · {imp.status.replace("_", " ")}
                    </p>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </Card>
  );
}

function StockTab({
  canManage,
  approvalStatus,
}: {
  canManage: boolean;
  approvalStatus: string;
}) {
  const { data: inventory = [], isLoading: invLoading, isError: invError, refetch: refetchInv } =
    useShopInventoryQuery(undefined, { skip: !canManage });
  const { data: imports = [], refetch: refetchImports } = useShopInventoryImportsQuery(undefined, {
    skip: !canManage,
  });
  const savedCatalogRef = useRef<HTMLDivElement>(null);
  const reviewPanelRef = useRef<HTMLDivElement>(null);
  const [uploadInventory, { isLoading: uploading }] = useUploadShopInventoryMutation();
  const [submitImport, { isLoading: submitting }] = useSubmitShopInventoryImportMutation();
  const [cancelImport] = useCancelShopInventoryImportMutation();
  const [updateInventoryItem] = useUpdateShopInventoryItemMutation();
  const [pendingImport, setPendingImport] = useState<ShopInventoryImportResult | null>(null);
  const [reviewRows, setReviewRows] = useState<ShopInventoryPreviewRow[]>([]);
  const [processingImportId, setProcessingImportId] = useState<number | null>(null);
  const [finishedImportIds, setFinishedImportIds] = useState<number[]>([]);
  const [selectedImportId, setSelectedImportId] = useState<number | null>(null);
  const { data: processingImport } = useShopInventoryImportQuery(processingImportId!, {
    skip: !processingImportId,
    pollingInterval: processingImportId ? 2000 : 0,
  });
  const { data: stock = [], isLoading, refetch } = useShopStockQuery(undefined, { skip: !canManage });
  const [updateStock] = useUpdateShopStockMutation();
  const [addInventoryItem, { isLoading: addingStock }] = useAddShopInventoryItemMutation();
  const [manualSku, setManualSku] = useState("");
  const [manualName, setManualName] = useState("");
  const [manualBrand, setManualBrand] = useState("");
  const [manualPrice, setManualPrice] = useState("");
  const [manualQty, setManualQty] = useState("");
  const [manualUnit, setManualUnit] = useState("piece");
  const { enqueueSnackbar } = useSnackbar();
  const access = useAppSelector((s) => s.auth.access);

  useEffect(() => {
    if (!processingImport || !processingImportId) return;
    if (processingImport.status === "pending_review") {
      setPendingImport(processingImport);
      setReviewRows(processingImport.preview_rows || []);
      setProcessingImportId(null);
      enqueueSnackbar("Review extracted rows, then submit to save", { variant: "info" });
      requestAnimationFrame(() => {
        reviewPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    } else if (processingImport.status === "failed") {
      const msg =
        processingImport.error_details?.[0]?.error ||
        String(processingImport.extraction_metadata?.error || "Document extraction failed");
      enqueueSnackbar(msg, { variant: "error" });
      setProcessingImportId(null);
    } else if (processingImport.status === "cancelled") {
      setProcessingImportId(null);
    }
  }, [processingImport, processingImportId, enqueueSnackbar]);

  useEffect(() => {
    if (!canManage || pendingImport || processingImportId) return;
    const inProgress = imports.find((imp) => imp.status === "processing");
    if (inProgress) {
      setProcessingImportId(inProgress.id);
      return;
    }
    const awaitingReview = imports.find(
      (imp) =>
        imp.status === "pending_review" &&
        !finishedImportIds.includes(imp.id) &&
        (imp.preview_rows?.length ?? 0) > 0,
    );
    if (awaitingReview) {
      setPendingImport(awaitingReview);
      setReviewRows(awaitingReview.preview_rows || []);
    }
  }, [canManage, imports, pendingImport, processingImportId, finishedImportIds]);

  useEffect(() => {
    if (imports.length === 0) return;
    if (!selectedImportId || !imports.some((imp) => imp.id === selectedImportId)) {
      setSelectedImportId(imports[0].id);
    }
  }, [imports, selectedImportId]);

  const serverPendingImport = imports.find(
    (imp) =>
      imp.status === "pending_review" &&
      !finishedImportIds.includes(imp.id) &&
      (imp.preview_rows?.length ?? 0) > 0,
  );
  const activePendingImport = pendingImport ?? serverPendingImport ?? null;
  const activeReviewRows =
    reviewRows.length > 0 ? reviewRows : activePendingImport?.preview_rows ?? [];
  const isReviewMode =
    !!activePendingImport &&
    activePendingImport.status === "pending_review" &&
    activeReviewRows.length > 0;
  const latestFailedImport = imports.find((imp) => imp.status === "failed");

  const updateReviewRow = (idx: number, patch: Partial<ShopInventoryPreviewRow>) => {
    const base = reviewRows.length > 0 ? reviewRows : activeReviewRows;
    const next = [...base];
    next[idx] = { ...base[idx], ...patch };
    setReviewRows(next);
  };

  const submitReviewToCatalog = async () => {
    if (!activePendingImport || activeReviewRows.length === 0) return;
    try {
      const submittedId = activePendingImport.id;
      const result = await submitImport({
        importId: submittedId,
        rows: activeReviewRows,
      }).unwrap();
      setFinishedImportIds((ids) => (ids.includes(submittedId) ? ids : [...ids, submittedId]));
      setPendingImport(null);
      setReviewRows([]);
      await Promise.all([refetchInv(), refetchImports(), refetch()]);
      const total = result.catalog_count ?? result.rows_imported;
      enqueueSnackbar(
        `Saved ${result.rows_imported} SKU line${result.rows_imported === 1 ? "" : "s"} — ${total} total in your catalog`,
        { variant: result.rows_failed ? "warning" : "success" },
      );
      savedCatalogRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (err: unknown) {
      const detail =
        err &&
        typeof err === "object" &&
        "data" in err &&
        err.data &&
        typeof err.data === "object" &&
        "detail" in err.data &&
        typeof (err.data as { detail: unknown }).detail === "string"
          ? (err.data as { detail: string }).detail
          : "Submit failed — check all rows have sku, name, price, quantity, and unit";
      enqueueSnackbar(detail, { variant: "error" });
    }
  };

  if (canManage && (isLoading || invLoading)) return <LoadingState label="Loading stock" />;

  if (!canManage) {
    return (
      <div className="space-y-4">
        <PageSection
          title="SKU catalog (CSV / Excel / PDF / image)"
          description="Upload → review & edit → submit. Available after your shop is approved."
        >
          <Card className="p-5 space-y-3 opacity-90">
            <p className="text-sm">
              Current status: <strong className="capitalize">{approvalStatus}</strong>
            </p>
            <p className="text-sm opacity-80">
              Once an admin approves your shop, you will see:
            </p>
            <ul className="text-sm list-disc pl-5 space-y-1 opacity-80">
              <li>Download CSV template</li>
              <li>Upload CSV, Excel (.xlsx), PDF, or a photo of a price list</li>
              <li>Review and edit name, price, quantity, unit</li>
              <li>Submit to save your private SKU catalog</li>
            </ul>
            <p className="text-xs text-muted">
              Required columns: <code>sku</code>, <code>name</code>, <code>price</code>,{" "}
              <code>quantity</code>, <code>unit</code>
            </p>
          </Card>
        </PageSection>
      </div>
    );
  }

  if (invError) {
    return (
      <Card className="p-6 space-y-2 text-sm">
        <p className="font-semibold text-red-700">Could not load inventory</p>
        <p className="opacity-80">Run backend migrations: python manage.py migrate</p>
        <Button type="button" onClick={() => refetchInv()}>Retry</Button>
      </Card>
    );
  }

  const downloadTemplate = async () => {
    const base = import.meta.env.VITE_API_URL || "/api/v1";
    const res = await fetch(`${base}/parts/shop/inventory/template.csv`, {
      headers: access ? { Authorization: `Bearer ${access}` } : {},
    });
    if (!res.ok) {
      enqueueSnackbar("Could not download template", { variant: "error" });
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "shop-inventory-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={`space-y-4 ${isReviewMode ? "pb-28" : ""}`}>
      <div className="flex flex-col xl:flex-row gap-4 items-start">
        <div className="flex-1 min-w-0 w-full space-y-4">
      <PageSection
        title="SKU catalog (CSV / Excel / PDF / image)"
        description="Upload → review & edit rows → submit to save. Spreadsheet columns: sku, name, price, quantity, unit. PDFs and photos are parsed automatically."
      >
        <Card className="p-4 space-y-3">
          <p className="text-xs opacity-70">
            Data is private to your shop. Other shop owners cannot see your SKUs. Platform admins can
            audit all shops.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <Button type="button" variant="secondary" className="text-sm" onClick={() => downloadTemplate()}>
              Download template CSV
            </Button>
            <label className="ui-btn ui-btn-primary text-sm cursor-pointer">
              {uploading ? "Uploading…" : "Upload file"}
              <input
                type="file"
                accept=".csv,.xlsx,.xlsm,.pdf,.jpg,.jpeg,.png,.webp"
                className="hidden"
                disabled={uploading || isReviewMode || !!processingImportId}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const result = await uploadInventory(file).unwrap();
                    setSelectedImportId(result.id);
                    refetchImports();
                    if (result.status === "processing") {
                      setProcessingImportId(result.id);
                      enqueueSnackbar("Extracting rows from document…", { variant: "info" });
                    } else {
                      setPendingImport(result);
                      setReviewRows(result.preview_rows || []);
                      enqueueSnackbar("Review your data, then click Submit to save", { variant: "info" });
                      requestAnimationFrame(() => {
                        reviewPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
                      });
                    }
                  } catch {
                    enqueueSnackbar("Upload failed — check file format and columns", { variant: "error" });
                  }
                  e.target.value = "";
                }}
              />
            </label>
          </div>
          {processingImportId && (
            <Card className="p-4 space-y-2 border-[var(--color-sky)]/50 bg-[var(--color-sky)]/5">
              <p className="font-semibold text-sm">Extracting document…</p>
              <p className="text-xs opacity-70">
                {processingImport?.original_filename || "Your file"} — reading tables and text. This usually takes a
                few seconds.
              </p>
              <Button
                type="button"
                variant="secondary"
                className="text-sm"
                onClick={async () => {
                  try {
                    await cancelImport(processingImportId).unwrap();
                    setProcessingImportId(null);
                    enqueueSnackbar("Import cancelled", { variant: "info" });
                  } catch {
                    enqueueSnackbar("Could not cancel", { variant: "error" });
                  }
                }}
              >
                Cancel extraction
              </Button>
            </Card>
          )}
          {imports[0] && imports[0].status === "completed" && !isReviewMode && (
            <p className="text-xs text-muted">
              Last saved import: {imports[0].original_filename} ({imports[0].rows_imported} rows)
            </p>
          )}
          {latestFailedImport && !isReviewMode && (
            <Card className="p-3 border-red-300/60 bg-red-50 dark:bg-red-950/20 space-y-1">
              <p className="text-sm font-semibold text-red-700 dark:text-red-300">
                Last upload failed: {latestFailedImport.original_filename}
              </p>
              <p className="text-xs opacity-80">
                {latestFailedImport.error_details?.[0]?.error ||
                  String(latestFailedImport.extraction_metadata?.error || "Could not read file")}
              </p>
              <p className="text-xs opacity-70">Try CSV/Excel, or a clearer PDF/photo.</p>
            </Card>
          )}
        </Card>

        {isReviewMode && activePendingImport && (
          <div ref={reviewPanelRef} id="inventory-review-panel">
          <Card className="p-4 space-y-3 border-2 border-[var(--color-amber)] bg-[var(--color-amber)]/10 shadow-md">
            <div className="flex flex-wrap justify-between gap-2 items-center">
              <div>
                <p className="font-semibold text-base">Review &amp; submit your upload</p>
                <p className="text-xs opacity-70">
                  {activePendingImport.original_filename}
                  {activePendingImport.source_type &&
                  activePendingImport.source_type !== "csv" &&
                  activePendingImport.source_type !== "xlsx"
                    ? ` · extracted from ${activePendingImport.source_type}`
                    : ""}
                  {" · "}
                  {activeReviewRows.length} rows · not saved yet
                </p>
              </div>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  className="text-sm"
                  disabled={submitting}
                  onClick={async () => {
                    try {
                      await cancelImport(activePendingImport.id).unwrap();
                      setPendingImport(null);
                      setReviewRows([]);
                      refetchImports();
                      enqueueSnackbar("Import cancelled", { variant: "info" });
                    } catch {
                      enqueueSnackbar("Could not cancel", { variant: "error" });
                    }
                  }}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  className="text-sm"
                  disabled={submitting}
                  onClick={() => submitReviewToCatalog()}
                >
                  {submitting ? "Saving…" : "Submit to shop catalog"}
                </Button>
              </div>
            </div>
            <div className="overflow-x-auto max-h-80 overflow-y-auto">
              <table className="ui-table w-full text-sm">
                <thead>
                  <tr>
                    <th>SKU</th>
                    <th>Name</th>
                    <th>Price ₹</th>
                    <th>Qty</th>
                    <th>Unit</th>
                    <th>Match</th>
                  </tr>
                </thead>
                <tbody>
                  {activeReviewRows.map((row, idx) => (
                    <tr
                      key={`${row.sku}-${idx}`}
                      className={
                        row.confidence !== undefined && row.confidence < 0.8
                          ? "bg-[var(--color-amber)]/15"
                          : undefined
                      }
                    >
                      <td className="font-mono text-xs">{row.sku}</td>
                      <td>
                        <input
                          className="ui-field text-xs min-w-[8rem]"
                          value={row.name}
                          onChange={(e) => updateReviewRow(idx, { name: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="ui-field text-xs w-20"
                          type="number"
                          value={row.price}
                          onChange={(e) => updateReviewRow(idx, { price: e.target.value })}
                        />
                      </td>
                      <td>
                        <input
                          className="ui-field text-xs w-16"
                          type="number"
                          value={row.quantity}
                          onChange={(e) =>
                            updateReviewRow(idx, { quantity: Number(e.target.value) || 0 })
                          }
                        />
                      </td>
                      <td>
                        <input
                          className="ui-field text-xs w-16"
                          value={row.unit}
                          onChange={(e) => updateReviewRow(idx, { unit: e.target.value })}
                        />
                      </td>
                      <td className="text-xs text-muted whitespace-nowrap">
                        {row.confidence !== undefined
                          ? row.confidence < 0.8
                            ? `${Math.round(row.confidence * 100)}% — check`
                            : `${Math.round(row.confidence * 100)}%`
                          : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {activeReviewRows.some((r) => r.confidence !== undefined && r.confidence < 0.8) && (
              <p className="text-xs text-[var(--color-amber)]">
                Highlighted rows were guessed from OCR — please verify SKU, price, and quantity before submit.
              </p>
            )}
            <div className="sticky bottom-0 -mx-4 px-4 py-3 bg-[var(--color-amber)]/10 border-t border-[var(--color-amber)]/30 flex flex-wrap justify-between gap-2 items-center">
              <p className="text-xs font-medium">
                Click submit to store {activeReviewRows.length} row
                {activeReviewRows.length === 1 ? "" : "s"} in your shop database.
              </p>
              <Button type="button" className="text-sm" disabled={submitting} onClick={() => submitReviewToCatalog()}>
                {submitting ? "Saving to database…" : "Submit to shop catalog"}
              </Button>
            </div>
          </Card>
          </div>
        )}

        {!isReviewMode && (
        <div ref={savedCatalogRef} id="saved-sku-catalog" className="scroll-mt-4 space-y-2">
          <p className="text-xs font-semibold text-muted uppercase tracking-wide">
            Your saved SKU catalog
          </p>
          {inventory.length > 0 && (
            <p className="text-xs text-muted">
              These items are saved in your shop database. Upload a new file to add or update SKUs.
            </p>
          )}
        {inventory.length === 0 ? (
          <EmptyState
            title="No SKU lines saved yet"
            description="Upload a file, review the rows, then submit to save your catalog."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="ui-table w-full text-sm">
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Name</th>
                  <th>Price</th>
                  <th>Qty</th>
                  <th>Unit</th>
                </tr>
              </thead>
              <tbody>
                {inventory.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono text-xs">{row.sku}</td>
                    <td>
                      <input
                        className="ui-field text-xs min-w-[8rem]"
                        defaultValue={row.name}
                        onBlur={async (e) => {
                          if (e.target.value === row.name) return;
                          await updateInventoryItem({ id: row.id, name: e.target.value });
                          refetchInv();
                          enqueueSnackbar("Name updated", { variant: "success" });
                        }}
                      />
                    </td>
                    <td>
                      <input
                        className="ui-field text-xs w-20"
                        type="number"
                        defaultValue={row.price}
                        onBlur={async (e) => {
                          if (e.target.value === row.price) return;
                          await updateInventoryItem({ id: row.id, price: e.target.value });
                          refetchInv();
                          enqueueSnackbar("Price updated", { variant: "success" });
                        }}
                      />
                    </td>
                    <td>
                      <input
                        className="ui-field text-xs w-16"
                        type="number"
                        defaultValue={row.quantity}
                        onBlur={async (e) => {
                          const q = Number(e.target.value);
                          if (q === row.quantity) return;
                          await updateInventoryItem({ id: row.id, quantity: q });
                          refetchInv();
                          enqueueSnackbar("Quantity updated", { variant: "success" });
                        }}
                      />
                    </td>
                    <td>
                      <input
                        className="ui-field text-xs w-16"
                        defaultValue={row.unit}
                        onBlur={async (e) => {
                          if (e.target.value === row.unit) return;
                          await updateInventoryItem({ id: row.id, unit: e.target.value });
                          refetchInv();
                          enqueueSnackbar("Unit updated", { variant: "success" });
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        </div>
        )}
      </PageSection>

      {isReviewMode && activePendingImport && (
        <div
          className="fixed bottom-0 inset-x-0 z-50 border-t border-[var(--color-amber)] bg-[var(--color-surface)]/98 backdrop-blur-md shadow-[0_-4px_24px_rgba(0,0,0,0.12)] px-4 py-3"
          role="region"
          aria-label="Submit inventory import"
        >
          <div className="mx-auto max-w-6xl flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold">Ready to save?</p>
              <p className="text-xs text-muted truncate">
                {activeReviewRows.length} row{activeReviewRows.length === 1 ? "" : "s"} from{" "}
                {activePendingImport.original_filename}
              </p>
            </div>
            <div className="flex gap-2 shrink-0">
              <Button
                type="button"
                variant="secondary"
                className="text-sm"
                disabled={submitting}
                onClick={async () => {
                  try {
                    await cancelImport(activePendingImport.id).unwrap();
                    setPendingImport(null);
                    setReviewRows([]);
                    refetchImports();
                    enqueueSnackbar("Import cancelled", { variant: "info" });
                  } catch {
                    enqueueSnackbar("Could not cancel", { variant: "error" });
                  }
                }}
              >
                Cancel
              </Button>
              <Button
                type="button"
                className="text-sm min-w-[10rem]"
                disabled={submitting}
                onClick={() => submitReviewToCatalog()}
              >
                {submitting ? "Saving…" : "Submit to shop catalog"}
              </Button>
            </div>
          </div>
        </div>
      )}

        </div>

        <aside className="w-full xl:w-80 shrink-0">
          <UploadedFilesPanel
            imports={imports}
            selectedImportId={selectedImportId}
            onSelectImport={setSelectedImportId}
            access={access}
            onDownloadError={() =>
              enqueueSnackbar("Could not download file", { variant: "error" })
            }
          />
        </aside>
      </div>

      <PageSection
        title="Catalog-linked stock"
        description="SKUs from your saved catalog appear here for mechanic search and sales. Synced automatically when you submit an import."
      >
        {stock.length === 0 ? (
          <EmptyState
            title="No stock lines"
            description="Submit a SKU import above, or add stock manually at the bottom of this page."
          />
        ) : (
          <ul className="space-y-2">
            {stock.map((row) => (
              <li key={row.id} className="ui-card p-3 flex flex-wrap gap-3 items-end justify-between">
                <div className="min-w-0">
                  {row.sku && (
                    <p className="font-mono text-[10px] text-muted uppercase tracking-wide">{row.sku}</p>
                  )}
                  <p className="font-semibold text-sm">{row.product.brand} {row.product.name}</p>
                  <p className="text-xs text-muted">{row.product.category?.name}</p>
                </div>
                <div className="flex flex-wrap gap-2 items-end">
                  <label className="text-xs">
                    Price ₹
                    <input
                      className="ui-field w-24 ml-1"
                      type="number"
                      defaultValue={row.price}
                      onBlur={async (e) => {
                        await updateStock({ id: row.id, price: e.target.value });
                        refetch();
                      }}
                    />
                  </label>
                  <label className="text-xs">
                    Qty
                    <input
                      className="ui-field w-20 ml-1"
                      type="number"
                      defaultValue={row.quantity}
                      onBlur={async (e) => {
                        await updateStock({ id: row.id, quantity: Number(e.target.value) });
                        refetch();
                      }}
                    />
                  </label>
                </div>
              </li>
            ))}
          </ul>
        )}
      </PageSection>

      <PageSection
        title="Shop stock"
        description="Add and manage your products manually. These items are used in Record sale. Same SKU updates an existing line."
      >
        <Card className="p-4 space-y-4">
          <div>
            <h3 className="font-semibold text-sm">Add stock manually</h3>
            <p className="text-xs text-muted mt-1">
              Enter SKU, product name, price, quantity, and unit yourself — or use bulk import above for many items
              at once.
            </p>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field
              label="SKU"
              value={manualSku}
              onChange={(e) => setManualSku(e.target.value)}
              placeholder="e.g. BRK-PAD-001"
            />
            <Field
              label="Product name"
              value={manualName}
              onChange={(e) => setManualName(e.target.value)}
              placeholder="e.g. Front brake pads"
            />
            <Field
              label="Brand (optional)"
              value={manualBrand}
              onChange={(e) => setManualBrand(e.target.value)}
              placeholder="e.g. Bosch"
            />
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <Field
              label="Price ₹"
              type="number"
              min={0}
              step="0.01"
              value={manualPrice}
              onChange={(e) => setManualPrice(e.target.value)}
            />
            <Field
              label="Quantity"
              type="number"
              min={0}
              value={manualQty}
              onChange={(e) => setManualQty(e.target.value)}
            />
            <Field
              label="Unit"
              value={manualUnit}
              onChange={(e) => setManualUnit(e.target.value)}
              placeholder="piece"
            />
          </div>
          <Button
            type="button"
            disabled={addingStock}
            onClick={async () => {
              const sku = manualSku.trim();
              const name = manualName.trim();
              if (!sku) {
                enqueueSnackbar("Enter a SKU", { variant: "warning" });
                return;
              }
              if (!name) {
                enqueueSnackbar("Enter a product name", { variant: "warning" });
                return;
              }
              if (!manualPrice || Number(manualPrice) < 0) {
                enqueueSnackbar("Enter a valid price", { variant: "warning" });
                return;
              }
              try {
                const result = await addInventoryItem({
                  sku,
                  name,
                  brand: manualBrand.trim(),
                  price: manualPrice,
                  quantity: Number(manualQty) || 0,
                  unit: manualUnit.trim() || "piece",
                }).unwrap();
                enqueueSnackbar(
                  result.created ? "Stock added to shop" : `SKU "${sku}" updated`,
                  { variant: "success" },
                );
                setManualSku("");
                setManualName("");
                setManualBrand("");
                setManualPrice("");
                setManualQty("");
                setManualUnit("piece");
                refetchInv();
                refetch();
              } catch (e: unknown) {
                const detail = (e as { data?: { detail?: string } })?.data?.detail;
                enqueueSnackbar(detail || "Could not add stock", { variant: "error" });
              }
            }}
          >
            {addingStock ? "Saving…" : "Add to shop stock"}
          </Button>
        </Card>
      </PageSection>
    </div>
  );
}

function DiscountsTab() {
  const { data: rules = [], refetch } = useShopDiscountsQuery();
  const [createRule, { isLoading: saving }] = useCreateShopDiscountMutation();
  const [deleteRule] = useDeleteShopDiscountMutation();
  const [mechQ, setMechQ] = useState("");
  const { data: allMechanics = [], isFetching: mechanicsLoading } = useShopMechanicLookupQuery("");
  const [name, setName] = useState("Loyal mechanic");
  const [pct, setPct] = useState("5");
  const [minCount, setMinCount] = useState("3");
  const [minSpend, setMinSpend] = useState("500");
  const [mechanicScope, setMechanicScope] = useState<"all" | "specific">("all");
  const [mechanicId, setMechanicId] = useState<number | null>(null);
  const { enqueueSnackbar } = useSnackbar();

  const filteredMechanics = useMemo(() => {
    const q = mechQ.trim().toLowerCase();
    if (!q) return allMechanics;
    return allMechanics.filter((m) => {
      const name = m.full_name.toLowerCase();
      const phone = (m.phone || "").replace(/\s/g, "");
      return name.startsWith(q) || phone.startsWith(q);
    });
  }, [allMechanics, mechQ]);

  const selectedMechanic = allMechanics.find((m) => m.id === mechanicId);
  const isInstantDiscount = Number(minCount) === 0 && Number(minSpend) === 0;

  const resetForm = () => {
    setName("Loyal mechanic");
    setPct("5");
    setMinCount("3");
    setMinSpend("500");
    setMechanicScope("all");
    setMechanicId(null);
    setMechQ("");
  };

  const saveRule = async () => {
    if (mechanicScope === "specific" && !mechanicId) {
      enqueueSnackbar("Select a mechanic for this rule", { variant: "warning" });
      return;
    }
    if (!pct || Number(pct) <= 0) {
      enqueueSnackbar("Enter a discount percentage greater than 0", { variant: "warning" });
      return;
    }
    try {
      await createRule({
        name,
        discount_percent: pct,
        min_purchase_count: Number(minCount) || 0,
        min_total_spend: minSpend || "0",
        is_active: true,
        mechanic: mechanicScope === "specific" && mechanicId ? mechanicId : null,
      }).unwrap();
      enqueueSnackbar("Discount rule saved — applies on Record sale", { variant: "success" });
      refetch();
      resetForm();
    } catch {
      enqueueSnackbar("Could not create rule", { variant: "error" });
    }
  };

  return (
    <div className="space-y-4">
      <Card className="p-4 text-sm space-y-2 bg-[var(--color-forest)]/5 border-[var(--color-forest)]/20">
        <p className="font-semibold">How discounts work</p>
        <ol className="list-decimal pl-5 space-y-1 text-muted text-xs">
          <li>Create a rule below (for one mechanic or all mechanics).</li>
          <li>When you <strong>Record sale</strong>, the mechanic must meet min visits &amp; spend (unless set to 0).</li>
          <li>The discount % is applied to each line and reduces the sale total automatically.</li>
        </ol>
      </Card>

      <PageSection
        title="Active discount rules"
        description="Best matching rule is applied when you record a sale to a mechanic."
      >
        {rules.length === 0 ? (
          <EmptyState
            title="No discount rules yet"
            description="Create a rule below to offer loyalty pricing to mechanics at your shop."
          />
        ) : (
          <ul className="space-y-2">
            {rules.map((r) => (
              <li key={r.id} className="ui-card p-3 flex justify-between gap-2 text-sm">
                <div>
                  <p className="font-semibold">{r.name || `Rule #${r.id}`}</p>
                  <p className="text-muted text-xs">
                    <span className="font-medium text-[var(--color-forest)]">{r.discount_percent}% off</span>
                    {" · "}
                    {r.mechanic_name ? (
                      <span>For <strong>{r.mechanic_name}</strong></span>
                    ) : (
                      <span>For <strong>all mechanics</strong></span>
                    )}
                  </p>
                  <p className="text-muted text-xs mt-0.5">
                    Qualifies after {r.min_purchase_count} visit{r.min_purchase_count === 1 ? "" : "s"} and ₹
                    {r.min_total_spend} total spend at your shop
                    {Number(r.min_purchase_count) === 0 && Number(r.min_total_spend) === 0
                      ? " (instant — no history required)"
                      : ""}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  className="!text-red-600 text-xs shrink-0"
                  onClick={async () => {
                    await deleteRule(r.id);
                    refetch();
                    enqueueSnackbar("Rule removed", { variant: "info" });
                  }}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        )}
      </PageSection>

      <Card className="p-4 space-y-4">
        <h3 className="font-semibold">New discount rule</h3>

        <Field label="Rule name" value={name} onChange={(e) => setName(e.target.value)} />

        <div className="space-y-2">
          <span className="text-sm font-medium">Apply to</span>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setMechanicScope("all");
                setMechanicId(null);
              }}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                mechanicScope === "all"
                  ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                  : "border-[var(--color-border)]"
              }`}
            >
              All mechanics
            </button>
            <button
              type="button"
              onClick={() => setMechanicScope("specific")}
              className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                mechanicScope === "specific"
                  ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                  : "border-[var(--color-border)]"
              }`}
            >
              One mechanic
            </button>
          </div>
        </div>

        {mechanicScope === "specific" && (
          <div className="space-y-3 rounded-lg border border-[var(--color-border)] p-3 bg-[var(--color-surface-muted)]/40">
            <div className="space-y-2">
              <span className="text-sm font-medium">Select mechanic</span>
              <input
                className="ui-field"
                type="search"
                placeholder="Type name start e.g. su for Suresh…"
                value={mechQ}
                onChange={(e) => {
                  const next = e.target.value;
                  setMechQ(next);
                  const q = next.trim().toLowerCase();
                  if (!q) return;
                  const stillVisible = allMechanics.some((m) => {
                    const name = m.full_name.toLowerCase();
                    const phone = (m.phone || "").replace(/\s/g, "");
                    return (
                      m.id === mechanicId &&
                      (name.startsWith(q) || phone.startsWith(q))
                    );
                  });
                  if (mechanicId && !stillVisible) setMechanicId(null);
                }}
                aria-label="Search mechanics by name or phone"
              />
              <select
                className="ui-field"
                value={mechanicId ?? ""}
                onChange={(e) => setMechanicId(Number(e.target.value) || null)}
              >
                <option value="">
                  {mechanicsLoading
                    ? "Loading mechanics…"
                    : filteredMechanics.length === 0
                      ? mechQ.trim()
                        ? `No names starting with "${mechQ.trim()}"`
                        : "No approved mechanics found"
                      : `Choose a mechanic (${filteredMechanics.length} shown)`}
                </option>
                {filteredMechanics.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.full_name} · {m.phone}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted">
                Names are filtered as you type — e.g. <strong>su</strong> shows <strong>Suresh M</strong>.
              </p>
            </div>
            {allMechanics.length === 0 && !mechanicsLoading && (
              <p className="text-xs text-muted">
                No approved mechanics in the system. Run{" "}
                <code className="text-xs">python manage.py seed_data</code> for demo account{" "}
                <strong>Suresh M</strong>.
              </p>
            )}
            {mechQ.trim() && filteredMechanics.length === 0 && allMechanics.length > 0 && (
              <p className="text-xs text-muted">
                No mechanic name starts with &quot;{mechQ.trim()}&quot;. Try another spelling.
              </p>
            )}
            {selectedMechanic && (
              <p className="text-xs text-[var(--color-forest)] font-medium">
                Discount will apply only to {selectedMechanic.full_name}
              </p>
            )}
          </div>
        )}

        <Field
          label="Discount %"
          hint="Percentage taken off each product line on Record sale."
          value={pct}
          onChange={(e) => setPct(e.target.value)}
        />

        <div className="grid sm:grid-cols-2 gap-3">
          <Field
            label="Min purchases (visits)"
            hint="Past sales at your shop. Use 0 for instant discount."
            value={minCount}
            onChange={(e) => setMinCount(e.target.value)}
          />
          <Field
            label="Min total spend ₹"
            hint="Total past spend at your shop. Use 0 for instant."
            value={minSpend}
            onChange={(e) => setMinSpend(e.target.value)}
          />
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            className="text-xs"
            onClick={() => {
              setMinCount("0");
              setMinSpend("0");
              enqueueSnackbar("Instant discount — applies on first sale", { variant: "info" });
            }}
          >
            Use instant discount (0 visits, ₹0)
          </Button>
        </div>

        {isInstantDiscount && (
          <p className="text-xs text-[var(--color-forest)] font-medium">
            This rule applies immediately on the next Record sale (no purchase history required).
          </p>
        )}

        <Button type="button" disabled={saving} onClick={saveRule}>
          {saving ? "Saving…" : "Save rule"}
        </Button>
      </Card>
    </div>
  );
}

type SaleCartLine = {
  productId: number;
  productName: string;
  unitPrice: number;
  maxQty: number;
  quantity: number;
};

function SalesTab() {
  const { data: sales = [], refetch: refetchSales } = useShopSalesQuery();
  const [createSale, { isLoading: recording }] = useCreateShopSaleMutation();
  const [updateSalePayment, { isLoading: savingPayment }] = useUpdateShopSalePaymentMutation();
  const [voidSale, { isLoading: voidingSale }] = useVoidShopSaleMutation();
  const [buyerType, setBuyerType] = useState<ShopSaleType>("mechanic");
  const [mechQ, setMechQ] = useState("");
  const { data: allMechanics = [], isFetching: mechanicsLoading } = useShopMechanicLookupQuery("");
  const [mechanicId, setMechanicId] = useState<number | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [saleNotes, setSaleNotes] = useState("");
  const [paymentTiming, setPaymentTiming] = useState<"now" | "later">("later");
  const [paymentMethod, setPaymentMethod] = useState<ShopPaymentMethod | "">("account");
  const [payModalSale, setPayModalSale] = useState<ShopSale | null>(null);
  const [payModalMethod, setPayModalMethod] = useState<ShopPaymentMethod>("cash");

  const filteredMechanics = useMemo(() => {
    const q = mechQ.trim().toLowerCase();
    if (!q) return allMechanics;
    return allMechanics.filter((m) => {
      const name = m.full_name.toLowerCase();
      const phone = (m.phone || "").replace(/\s/g, "");
      return name.startsWith(q) || phone.startsWith(q);
    });
  }, [allMechanics, mechQ]);

  const selectedMechanic = allMechanics.find((m) => m.id === mechanicId);
  const isMechanicSale = buyerType === "mechanic";
  const { data: mechStats } = useShopMechanicStatsQuery(mechanicId!, {
    skip: !isMechanicSale || !mechanicId,
  });
  const [productId, setProductId] = useState("");
  const [qty, setQty] = useState("1");
  const [cart, setCart] = useState<SaleCartLine[]>([]);
  const { data: stock = [], refetch: refetchStock } = useShopStockQuery();
  const { enqueueSnackbar } = useSnackbar();

  const selectedStock = stock.find((s) => String(s.product.id) === productId);
  const discountPct = isMechanicSale && mechStats ? Number(mechStats.discount_percent) || 0 : 0;

  const cartSubtotal = cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const cartDiscount = cartSubtotal * (discountPct / 100);
  const cartTotal = cartSubtotal - cartDiscount;

  const addToCart = () => {
    if (isMechanicSale && !mechanicId) {
      enqueueSnackbar("Select a mechanic first (Step 1)", { variant: "warning" });
      return;
    }
    if (!productId || !selectedStock) {
      enqueueSnackbar("Select a product from your stock", { variant: "warning" });
      return;
    }
    const addQty = Math.max(1, Number(qty) || 1);
    const existing = cart.find((line) => line.productId === selectedStock.product.id);
    const alreadyInCart = existing?.quantity ?? 0;
    if (alreadyInCart + addQty > selectedStock.quantity) {
      enqueueSnackbar(
        `Only ${selectedStock.quantity} in stock (${alreadyInCart} already in this sale)`,
        { variant: "error" },
      );
      return;
    }
    const productName = `${selectedStock.product.brand} ${selectedStock.product.name}`.trim();
    setCart((lines) => {
      if (existing) {
        return lines.map((line) =>
          line.productId === selectedStock.product.id
            ? { ...line, quantity: line.quantity + addQty }
            : line,
        );
      }
      return [
        ...lines,
        {
          productId: selectedStock.product.id,
          productName,
          unitPrice: Number(selectedStock.price),
          maxQty: selectedStock.quantity,
          quantity: addQty,
        },
      ];
    });
    setProductId("");
    setQty("1");
    enqueueSnackbar("Product added to sale", { variant: "success" });
  };

  const updateCartLineQty = (productIdToUpdate: number, nextQty: number) => {
    setCart((lines) =>
      lines
        .map((line) => {
          if (line.productId !== productIdToUpdate) return line;
          const capped = Math.min(Math.max(1, nextQty), line.maxQty);
          return { ...line, quantity: capped };
        })
        .filter((line) => line.quantity > 0),
    );
  };

  const removeCartLine = (productIdToRemove: number) => {
    setCart((lines) => lines.filter((line) => line.productId !== productIdToRemove));
  };

  const recordSale = async () => {
    if (isMechanicSale && !mechanicId) {
      enqueueSnackbar("Select a mechanic first", { variant: "warning" });
      return;
    }
    if (cart.length === 0) {
      enqueueSnackbar("Add at least one product to the sale", { variant: "warning" });
      return;
    }
    if (paymentTiming === "now" && !paymentMethod) {
      enqueueSnackbar("Select how the customer paid", { variant: "warning" });
      return;
    }
    if (paymentTiming === "now" && paymentMethod === "account") {
      enqueueSnackbar("Choose Cash, GPay, PhonePe, Paytm, or Card for immediate payment", {
        variant: "warning",
      });
      return;
    }
    const resolvedMethod =
      paymentTiming === "later" ? "account" : (paymentMethod as ShopPaymentMethod);
    const resolvedStatus = paymentTiming === "now" ? "paid" : "pending";
    try {
      await createSale({
        sale_type: buyerType,
        ...(isMechanicSale && mechanicId ? { mechanic_id: mechanicId } : {}),
        ...(!isMechanicSale
          ? {
              customer_name: customerName.trim(),
              customer_phone: customerPhone.trim(),
              notes: saleNotes.trim(),
            }
          : {}),
        payment_method: resolvedMethod,
        payment_status: resolvedStatus,
        lines: cart.map((line) => ({
          product_id: line.productId,
          quantity: line.quantity,
        })),
      }).unwrap();
      enqueueSnackbar(
        `Sale recorded — ${cart.length} product${cart.length === 1 ? "" : "s"}`,
        { variant: "success" },
      );
      setCart([]);
      setProductId("");
      setQty("1");
      if (!isMechanicSale) {
        setCustomerName("");
        setCustomerPhone("");
        setSaleNotes("");
        setPaymentTiming("now");
        setPaymentMethod("cash");
      } else {
        setPaymentTiming("later");
        setPaymentMethod("account");
      }
      refetchSales();
      refetchStock();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Sale failed", { variant: "error" });
    }
  };

  const step1Done = isMechanicSale ? !!mechanicId : true;
  const step2Done = cart.length > 0;

  const handleVoidSale = async (sale: ShopSale) => {
    if (
      !window.confirm(
        `Void sale #${sale.id} for ${formatSaleBuyerLabel(sale)}? Stock will be restored.`,
      )
    ) {
      return;
    }
    try {
      await voidSale(sale.id).unwrap();
      enqueueSnackbar("Sale voided — stock restored", { variant: "info" });
      refetchSales();
      refetchStock();
    } catch {
      enqueueSnackbar("Could not void sale", { variant: "error" });
    }
  };

  const confirmModalPayment = async () => {
    if (!payModalSale) return;
    try {
      await updateSalePayment({
        saleId: payModalSale.id,
        payment_method: payModalMethod,
        payment_status: "paid",
      }).unwrap();
      enqueueSnackbar(`Sale #${payModalSale.id} marked paid · ${formatPaymentMethodLabel(payModalMethod)}`, {
        variant: "success",
      });
      setPayModalSale(null);
      refetchSales();
    } catch {
      enqueueSnackbar("Could not update payment", { variant: "error" });
    }
  };

  return (
    <div className="space-y-4">
      <PageSection
        title="Record sale"
        description="Step 1: who is buying → Step 2: add products → Step 3: payment & record."
      >
        <Card className="p-4 space-y-4">
          <div className="space-y-2">
            <span className="text-sm font-medium">Who is buying?</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setBuyerType("mechanic");
                  setCustomerName("");
                  setCustomerPhone("");
                  setSaleNotes("");
                  setPaymentTiming("later");
                  setPaymentMethod("account");
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                  buyerType === "mechanic"
                    ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                    : "border-[var(--color-border)]"
                }`}
              >
                Mechanic
              </button>
              <button
                type="button"
                onClick={() => {
                  setBuyerType("walk_in");
                  setMechanicId(null);
                  setMechQ("");
                  setPaymentTiming("now");
                  setPaymentMethod("cash");
                }}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                  buyerType === "walk_in"
                    ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                    : "border-[var(--color-border)]"
                }`}
              >
                Walk-in customer
              </button>
            </div>
          </div>

          <ol className="flex flex-wrap gap-2 text-xs font-semibold">
            <li
              className={`rounded-full px-3 py-1 border ${
                step1Done
                  ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                  : "border-[var(--color-forest)] text-[var(--color-forest)]"
              }`}
            >
              1. {isMechanicSale ? "Select mechanic" : "Customer details"}
            </li>
            <li
              className={`rounded-full px-3 py-1 border ${
                step2Done
                  ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                  : step1Done
                    ? "border-[var(--color-forest)] text-[var(--color-forest)]"
                    : "border-[var(--color-border)] text-muted"
              }`}
            >
              2. Add products
            </li>
            <li
              className={`rounded-full px-3 py-1 border ${
                step1Done && step2Done
                  ? "border-[var(--color-forest)] text-[var(--color-forest)]"
                  : "border-[var(--color-border)] text-muted"
              }`}
            >
              3. Payment & record
            </li>
          </ol>

          <div className="space-y-3 rounded-lg border border-[var(--color-forest)]/30 bg-[var(--color-forest)]/5 p-4">
            {isMechanicSale ? (
              <>
                <p className="text-sm font-semibold">Step 1 — Select mechanic</p>
                <div className="space-y-2">
                  <span className="text-sm font-medium">Select mechanic</span>
                  <input
                    className="ui-field"
                    type="search"
                    placeholder="Type name start e.g. su for Suresh…"
                    value={mechQ}
                    onChange={(e) => {
                      const next = e.target.value;
                      setMechQ(next);
                      const q = next.trim().toLowerCase();
                      if (!q) return;
                      const stillVisible = allMechanics.some((m) => {
                        const name = m.full_name.toLowerCase();
                        const phone = (m.phone || "").replace(/\s/g, "");
                        return (
                          m.id === mechanicId &&
                          (name.startsWith(q) || phone.startsWith(q))
                        );
                      });
                      if (mechanicId && !stillVisible) setMechanicId(null);
                    }}
                    aria-label="Search mechanics by name or phone"
                  />
                  <select
                    className="ui-field"
                    value={mechanicId ?? ""}
                    onChange={(e) => setMechanicId(Number(e.target.value) || null)}
                  >
                    <option value="">
                      {mechanicsLoading
                        ? "Loading mechanics…"
                        : filteredMechanics.length === 0
                          ? mechQ.trim()
                            ? `No names starting with "${mechQ.trim()}"`
                            : "No approved mechanics found"
                          : `Choose a mechanic (${filteredMechanics.length} shown)`}
                    </option>
                    {filteredMechanics.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.full_name} · {m.phone}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-muted">
                    Names are filtered as you type — e.g. <strong>su</strong> shows <strong>Suresh M</strong>.
                  </p>
                </div>
                {allMechanics.length === 0 && !mechanicsLoading && (
                  <p className="text-xs text-muted">
                    No approved mechanics in the system. Run{" "}
                    <code className="text-xs">python manage.py seed_data</code> for demo account{" "}
                    <strong>Suresh M</strong> (mechanic@demo.com).
                  </p>
                )}
                {mechQ.trim() && filteredMechanics.length === 0 && allMechanics.length > 0 && (
                  <p className="text-xs text-muted">
                    No mechanic name starts with &quot;{mechQ.trim()}&quot;. Try another spelling.
                  </p>
                )}
                {selectedMechanic && (
                  <p className="text-xs font-medium text-[var(--color-forest)]">
                    Selected: {selectedMechanic.full_name} · {selectedMechanic.phone}
                  </p>
                )}
                {mechStats && (
                  <p className="text-xs text-muted">
                    History: {mechStats.purchase_count} visits · ₹{mechStats.total_spend} spent · current discount{" "}
                    {mechStats.discount_percent}%
                  </p>
                )}
              </>
            ) : (
              <>
                <p className="text-sm font-semibold">Step 1 — Walk-in customer (optional details)</p>
                <p className="text-xs text-muted">
                  Bike owner buying at the counter. Name and phone are optional — you can add products right away.
                  No mechanic loyalty discount applies.
                </p>
                <div className="grid sm:grid-cols-2 gap-3">
                  <Field
                    label="Customer name (optional)"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    placeholder="e.g. Ravi"
                  />
                  <Field
                    label="Phone (optional)"
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    placeholder="e.g. 9876501234"
                  />
                </div>
                <Field
                  label="Notes (optional)"
                  value={saleNotes}
                  onChange={(e) => setSaleNotes(e.target.value)}
                  placeholder="e.g. Cash, UPI"
                />
              </>
            )}
          </div>

          <div
            className={`border-t border-[var(--color-border)] pt-4 space-y-3 ${
              !step1Done ? "opacity-50 pointer-events-none" : ""
            }`}
          >
            <p className="text-sm font-semibold">Step 2 — Add products</p>
            {!step1Done && (
              <p className="text-xs text-[var(--color-amber)] font-medium">
                Select a mechanic above before adding products.
              </p>
            )}
            {step1Done && !isMechanicSale && (
              <p className="text-xs text-[var(--color-forest)] font-medium">
                Walk-in sale — add products below. Stock will be reduced when you record the sale.
              </p>
            )}
            <select
              className="ui-field"
              value={productId}
              disabled={!step1Done}
              onChange={(e) => setProductId(e.target.value)}
            >
              <option value="">Product from your stock</option>
              {stock.map((s) => {
                const inCart = cart.find((line) => line.productId === s.product.id)?.quantity ?? 0;
                const available = s.quantity - inCart;
                return (
                  <option key={s.id} value={s.product.id} disabled={available <= 0}>
                    {s.product.name} — ₹{s.price} (qty {available} available)
                  </option>
                );
              })}
            </select>
            <div className="flex flex-wrap gap-2 items-end">
              <Field
                label="Quantity"
                value={qty}
                disabled={!step1Done}
                onChange={(e) => setQty(e.target.value)}
                className="w-28"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={!step1Done || !productId}
                onClick={addToCart}
              >
                Add to sale
              </Button>
            </div>
          </div>

          {cart.length > 0 && (
            <div className="border-t border-[var(--color-border)] pt-4 space-y-3">
              {isMechanicSale && !mechanicId && (
                <div
                  className="rounded-lg border border-[var(--color-amber)]/60 bg-[var(--color-amber)]/10 px-3 py-2.5 text-xs text-[var(--color-ink)]"
                  role="alert"
                >
                  Products are in your cart, but <strong>Record sale</strong> stays disabled until you select a
                  mechanic in Step 1.
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold">
                  Step 3 — Payment & sale ({cart.length} product{cart.length === 1 ? "" : "s"})
                </p>
                <Button type="button" variant="ghost" className="text-xs" onClick={() => setCart([])}>
                  Clear cart
                </Button>
              </div>
              <div className="overflow-x-auto">
                <table className="ui-table w-full text-sm">
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Price</th>
                      <th>Qty</th>
                      <th>Line total</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {cart.map((line) => (
                      <tr key={line.productId}>
                        <td>{line.productName}</td>
                        <td>₹{line.unitPrice.toFixed(2)}</td>
                        <td>
                          <input
                            className="ui-field text-xs w-16"
                            type="number"
                            min={1}
                            max={line.maxQty}
                            value={line.quantity}
                            onChange={(e) =>
                              updateCartLineQty(line.productId, Number(e.target.value) || 1)
                            }
                          />
                        </td>
                        <td>₹{(line.unitPrice * line.quantity).toFixed(2)}</td>
                        <td>
                          <Button
                            type="button"
                            variant="ghost"
                            className="!text-red-600 text-xs"
                            onClick={() => removeCartLine(line.productId)}
                          >
                            Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg bg-[var(--color-surface-muted)]/60 p-3 text-sm space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted">Subtotal</span>
                  <span>₹{cartSubtotal.toFixed(2)}</span>
                </div>
                {discountPct > 0 && (
                  <div className="flex justify-between text-[var(--color-forest)]">
                    <span>Discount ({discountPct}%)</span>
                    <span>−₹{cartDiscount.toFixed(2)}</span>
                  </div>
                )}
                <div className="flex justify-between font-semibold text-base pt-1 border-t border-[var(--color-border)]">
                  <span>Estimated total</span>
                  <span>₹{cartTotal.toFixed(2)}</span>
                </div>
              </div>
              <div className="rounded-lg border border-[var(--color-border)] p-3 space-y-3 bg-[var(--color-surface-muted)]/30">
                <p className="text-sm font-semibold">Payment</p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentTiming("now");
                      setPaymentMethod(isMechanicSale ? "cash" : paymentMethod || "cash");
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                      paymentTiming === "now"
                        ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                        : "border-[var(--color-border)]"
                    }`}
                  >
                    Paid now
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPaymentTiming("later");
                      setPaymentMethod("account");
                    }}
                    className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                      paymentTiming === "later"
                        ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
                        : "border-[var(--color-border)]"
                    }`}
                  >
                    {isMechanicSale ? "On account (pay later)" : "Pay later"}
                  </button>
                </div>
                {paymentTiming === "now" ? (
                  <div className="space-y-2">
                    <p className="text-xs text-muted">
                      Customer pays ₹{cartTotal.toFixed(2)} — select how they paid (record only; no gateway).
                    </p>
                    <PaymentMethodPicker
                      value={paymentMethod}
                      onChange={setPaymentMethod}
                      includeAccount={false}
                    />
                  </div>
                ) : (
                  <p className="text-xs text-muted">
                    Sale saved as <strong>Pending</strong>. Collect payment later from Recent sales → Pay.
                  </p>
                )}
              </div>
              <Button
                type="button"
                disabled={(isMechanicSale && !mechanicId) || recording}
                onClick={recordSale}
                title={isMechanicSale && !mechanicId ? "Select a mechanic in Step 1 first" : undefined}
              >
                {recording
                  ? "Recording…"
                  : isMechanicSale && !mechanicId
                    ? "Select mechanic to record sale"
                    : `Record ${isMechanicSale ? "mechanic" : "walk-in"} sale (${cart.length} item${cart.length === 1 ? "" : "s"})`}
              </Button>
            </div>
          )}
        </Card>
      </PageSection>
      <PageSection title="Recent sales">
        <ul className="space-y-2 text-sm">
          {sales.length === 0 ? (
            <p className="text-muted text-sm">No sales recorded yet.</p>
          ) : (
            sales.slice(0, 15).map((s) => (
              <li key={s.id} className="ui-card p-3 space-y-2">
                <div className="flex justify-between gap-2">
                  <span className="font-medium">{formatSaleBuyerLabel(s)}</span>
                  <span className="font-semibold">₹{s.total}</span>
                </div>
                <p className="text-xs text-muted">
                  {s.sale_type === "walk_in" ? "Walk-in · " : "Mechanic · "}
                  {new Date(s.created_at).toLocaleString()}
                  {s.lines && s.lines.length > 0
                    ? ` · ${s.lines.length} product${s.lines.length === 1 ? "" : "s"}`
                    : ""}
                </p>
                <p className="text-xs">
                  {s.payment_status === "paid" ? (
                    <span className="text-[var(--color-forest)] font-semibold">
                      Paid
                      {s.payment_method ? ` · ${formatPaymentMethodLabel(s.payment_method)}` : ""}
                    </span>
                  ) : (
                    <span className="text-[var(--color-amber)] font-semibold">Payment pending</span>
                  )}
                </p>
                {s.lines && s.lines.length > 0 && (
                  <ul className="text-xs text-muted space-y-0.5">
                    {s.lines.map((line) => (
                      <li key={line.id}>
                        {line.product_name} × {line.quantity} — ₹{line.line_total}
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex flex-wrap gap-2 pt-1">
                  {s.payment_status === "pending" && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="text-xs"
                      disabled={voidingSale}
                      onClick={() => {
                        setPayModalSale(s);
                        setPayModalMethod("cash");
                      }}
                    >
                      Pay
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    className="!text-red-600 text-xs"
                    disabled={voidingSale}
                    onClick={() => handleVoidSale(s)}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))
          )}
        </ul>
      </PageSection>

      {payModalSale && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sale-payment-title"
        >
          <Card className="w-full max-w-md p-5 space-y-4">
            <div>
              <h3 id="sale-payment-title" className="font-semibold text-lg">Record payment</h3>
              <p className="text-sm text-muted mt-1">
                {formatSaleBuyerLabel(payModalSale)} · ₹{payModalSale.total}
              </p>
              <p className="text-xs text-muted mt-2">
                Ask the customer to pay via UPI or card, then select how they paid.
              </p>
            </div>
            <PaymentMethodPicker
              value={payModalMethod}
              onChange={setPayModalMethod}
              includeAccount={false}
            />
            <div className="flex flex-wrap gap-2 justify-end">
              <Button type="button" variant="ghost" onClick={() => setPayModalSale(null)}>
                Cancel
              </Button>
              <Button type="button" disabled={savingPayment} onClick={confirmModalPayment}>
                {savingPayment ? "Saving…" : "Mark as paid"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
