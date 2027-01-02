import type { ReactNode } from "react";
import type { ShopPaymentMethod, ShopSale } from "../../types";

export function formatSaleBuyerLabel(sale: ShopSale): string {
  if (sale.sale_type === "walk_in") {
    const phone = sale.customer_phone ? `, ${sale.customer_phone}` : "";
    return `${sale.buyer_name}${phone}`;
  }
  return sale.buyer_name || sale.mechanic_name || "Mechanic";
}

export const rupees = (amount: number | string) =>
  `₹${Number(amount).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const saleDate = (value: string) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

const SHOP_PAYMENT_METHODS: { id: ShopPaymentMethod; label: string }[] = [
  { id: "cash", label: "Cash" },
  { id: "gpay", label: "GPay" },
  { id: "phonepe", label: "PhonePe" },
  { id: "paytm", label: "Paytm" },
  { id: "card", label: "Card" },
  { id: "account", label: "On account" },
];

export function formatPaymentMethodLabel(method: string | null | undefined): string {
  if (!method) return "";
  return SHOP_PAYMENT_METHODS.find((m) => m.id === method)?.label ?? method;
}

export function Choice({
  chosen,
  onClick,
  children,
}: {
  chosen: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={chosen}
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
        chosen
          ? "bg-[var(--color-forest)] text-white border-[var(--color-forest)]"
          : "border-[var(--color-border)] bg-transparent text-[var(--color-ink)]"
      }`}
    >
      {children}
    </button>
  );
}

export function PaymentMethodPicker({
  value,
  onChange,
}: {
  value: ShopPaymentMethod | "";
  onChange: (method: ShopPaymentMethod) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {SHOP_PAYMENT_METHODS.filter((m) => m.id !== "account").map((method) => (
        <Choice key={method.id} chosen={value === method.id} onClick={() => onChange(method.id)}>
          {method.label}
        </Choice>
      ))}
    </div>
  );
}

export function SaleStatus({ sale }: { sale: ShopSale }) {
  const paid = sale.payment_status === "paid";
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${
        paid ? "bg-[#cfe9da] text-[#0b5d3b]" : "bg-[#ffe7a3] text-[#5c4300]"
      }`}
    >
      {paid ? `Paid${sale.payment_method ? `, ${formatPaymentMethodLabel(sale.payment_method)}` : ""}` : "Not paid yet"}
    </span>
  );
}
