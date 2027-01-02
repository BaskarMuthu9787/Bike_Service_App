import { useEffect, useState } from "react";
import { useSnackbar } from "notistack";
import { useShopBuyersQuery, useShopSalesHistoryQuery, useUpdateShopSalePaymentMutation } from "../../app/api";
import { Button, Card, EmptyState, Field, LoadingState, PageSection } from "../../components/ui";
import type { ShopBuyer, ShopSale, ShopSalesFilter } from "../../types";
import { Choice, PaymentMethodPicker, SaleStatus, formatSaleBuyerLabel, rupees, saleDate } from "./saleParts";

const NO_FILTER: ShopSalesFilter = { q: "", type: "", status: "", from: "", to: "" };

function BuyerType({ type }: { type: ShopSale["sale_type"] }) {
  return (
    <span className="rounded border border-[var(--color-border)] px-2 py-0.5 text-xs font-semibold">
      {type === "mechanic" ? "Mechanic" : "Walk-in"}
    </span>
  );
}

function SaleRow({ sale, onBuyer }: { sale: ShopSale; onBuyer?: () => void }) {
  const [updatePayment, { isLoading: saving }] = useUpdateShopSalePaymentMutation();
  const [choosing, setChoosing] = useState(false);
  const { enqueueSnackbar } = useSnackbar();

  return (
    <li className="ui-card flex flex-col gap-3 p-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="m-0 flex flex-wrap items-center gap-2">
            {onBuyer ? (
              <button
                type="button"
                onClick={onBuyer}
                className="cursor-pointer border-0 bg-transparent p-0 text-base font-semibold text-[var(--color-leaf)] underline underline-offset-4"
              >
                {formatSaleBuyerLabel(sale)}
              </button>
            ) : (
              <span className="text-base font-semibold">{formatSaleBuyerLabel(sale)}</span>
            )}
            <BuyerType type={sale.sale_type} />
          </p>
          <p className="m-0 mt-1 text-xs text-muted">
            Sale {sale.id}, {saleDate(sale.created_at)}
          </p>
        </div>
        <div className="text-right">
          <p className="m-0 text-lg font-bold">{rupees(sale.total)}</p>
          <SaleStatus sale={sale} />
        </div>
      </div>

      <ul className="m-0 list-none space-y-1 border-t border-[var(--color-border)] p-0 pt-2">
        {(sale.lines ?? []).map((line) => (
          <li key={line.id} className="flex justify-between gap-3">
            <span>
              {line.product_name} × {line.quantity}
            </span>
            <span className="shrink-0">{rupees(Number(line.unit_price) * line.quantity)}</span>
          </li>
        ))}
        {Number(sale.discount_amount) > 0 && (
          <li className="flex justify-between gap-3 text-[var(--color-leaf)]">
            <span>Offer</span>
            <span>-{rupees(sale.discount_amount)}</span>
          </li>
        )}
      </ul>
      {sale.notes && <p className="m-0 text-xs text-muted">Note: {sale.notes}</p>}

      {sale.payment_status === "pending" &&
        (choosing ? (
          <div className="space-y-2">
            <p className="m-0 font-semibold">How did they pay?</p>
            <PaymentMethodPicker
              value=""
              onChange={async (method) => {
                if (saving) return;
                try {
                  await updatePayment({ saleId: sale.id, payment_method: method, payment_status: "paid" }).unwrap();
                  enqueueSnackbar(`Sale ${sale.id} is paid`, { variant: "success" });
                } catch {
                  enqueueSnackbar("Could not save the payment. Try again.", { variant: "error" });
                }
              }}
            />
          </div>
        ) : (
          <Button type="button" variant="secondary" className="self-start text-xs" onClick={() => setChoosing(true)}>
            Mark as paid
          </Button>
        ))}
    </li>
  );
}

function Buyers({ onChoose }: { onChoose: (buyer: ShopBuyer) => void }) {
  const { data: buyers = [], isLoading, isError } = useShopBuyersQuery();
  if (isLoading) return <LoadingState label="Loading buyers" />;
  if (isError) return <EmptyState title="Buyers did not load" description="Open this page again in a moment." />;
  if (buyers.length === 0) {
    return (
      <EmptyState
        title="No buyers yet"
        description="Mechanics, and walk-in customers who give a phone number, will show here."
      />
    );
  }
  return (
    <div className="space-y-2">
      <div className="overflow-x-auto">
        <table className="ui-table w-full text-sm">
          <thead>
            <tr>
              <th>Buyer</th>
              <th>Type</th>
              <th>Purchases</th>
              <th>Paid</th>
              <th>Not paid</th>
              <th>Last purchase</th>
            </tr>
          </thead>
          <tbody>
            {buyers.map((buyer) => (
              <tr key={`${buyer.type}-${buyer.mechanic ?? buyer.phone}`}>
                <td>
                  <button
                    type="button"
                    onClick={() => onChoose(buyer)}
                    className="cursor-pointer border-0 bg-transparent p-0 text-left font-semibold text-[var(--color-leaf)] underline underline-offset-4"
                  >
                    {buyer.name}
                  </button>
                  <span className="block text-xs text-muted">{buyer.phone}</span>
                </td>
                <td>
                  <BuyerType type={buyer.type} />
                </td>
                <td>{buyer.purchases}</td>
                <td className="whitespace-nowrap">{rupees(buyer.spent)}</td>
                <td className="whitespace-nowrap">{Number(buyer.unpaid) > 0 ? rupees(buyer.unpaid) : "None"}</td>
                <td className="whitespace-nowrap">{saleDate(buyer.last_purchase)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="m-0 text-xs text-muted">
        Walk-in customers without a phone number are not in this list. Their sales are under All sales.
      </p>
    </div>
  );
}

export default function SalesHistoryTab() {
  const [view, setView] = useState<"sales" | "buyers">("sales");
  const [filter, setFilter] = useState<ShopSalesFilter>(NO_FILTER);
  const [buyer, setBuyer] = useState<{ name: string; mechanic?: number; phone?: string } | null>(null);
  const [page, setPage] = useState(1);
  const [words, setWords] = useState("");

  // Search after the owner stops typing.
  useEffect(() => {
    const wait = setTimeout(() => {
      setFilter((f) => ({ ...f, q: words.trim() }));
      setPage(1);
    }, 300);
    return () => clearTimeout(wait);
  }, [words]);

  const { data, isLoading, isFetching, isError } = useShopSalesHistoryQuery(
    { ...filter, mechanic: buyer?.mechanic, phone: buyer?.phone, page },
    { skip: view !== "sales" },
  );
  const filtered = Boolean(buyer || Object.values(filter).some(Boolean));
  const change = (next: Partial<ShopSalesFilter>) => {
    setFilter((f) => ({ ...f, ...next }));
    setPage(1);
  };
  const clear = () => {
    setFilter(NO_FILTER);
    setWords("");
    setBuyer(null);
    setPage(1);
  };
  const showBuyer = (next: typeof buyer) => {
    clear();
    setBuyer(next);
    setView("sales");
  };

  return (
    <PageSection title="Sales history" description="Who bought, what they bought, and how they paid.">
      <div className="flex flex-col gap-5">
        <div className="flex flex-wrap gap-2">
          <Choice chosen={view === "sales"} onClick={() => setView("sales")}>
            All sales
          </Choice>
          <Choice chosen={view === "buyers"} onClick={() => setView("buyers")}>
            Best buyers
          </Choice>
        </div>

        {view === "buyers" ? (
          <Buyers
            onChoose={(b) =>
              showBuyer({ name: b.name, ...(b.mechanic ? { mechanic: b.mechanic } : { phone: b.phone }) })
            }
          />
        ) : (
          <>
            <Card className="space-y-3 p-4">
              {buyer ? (
                <p className="m-0 text-sm">
                  Showing everything bought by <strong>{buyer.name}</strong>
                </p>
              ) : (
                <Field
                  label="Search by name or phone"
                  type="search"
                  value={words}
                  onChange={(e) => setWords(e.target.value)}
                  placeholder="Ravi or 98765"
                />
              )}
              <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
                {!buyer && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Buyer">
                    <Choice chosen={!filter.type} onClick={() => change({ type: "" })}>
                      All buyers
                    </Choice>
                    <Choice chosen={filter.type === "mechanic"} onClick={() => change({ type: "mechanic" })}>
                      Mechanics
                    </Choice>
                    <Choice chosen={filter.type === "walk_in"} onClick={() => change({ type: "walk_in" })}>
                      Walk-in
                    </Choice>
                  </div>
                )}
                <div className="flex flex-wrap gap-2" role="group" aria-label="Payment">
                  <Choice chosen={!filter.status} onClick={() => change({ status: "" })}>
                    Paid and not paid
                  </Choice>
                  <Choice chosen={filter.status === "paid"} onClick={() => change({ status: "paid" })}>
                    Paid
                  </Choice>
                  <Choice chosen={filter.status === "pending"} onClick={() => change({ status: "pending" })}>
                    Not paid
                  </Choice>
                </div>
                <Field label="From" type="date" value={filter.from} max={filter.to || undefined} onChange={(e) => change({ from: e.target.value })} />
                <Field label="To" type="date" value={filter.to} min={filter.from || undefined} onChange={(e) => change({ to: e.target.value })} />
                {filtered && (
                  <Button type="button" variant="ghost" className="text-xs" onClick={clear}>
                    Clear all
                  </Button>
                )}
              </div>
            </Card>

            {isLoading ? (
              <LoadingState label="Loading sales" />
            ) : isError || !data ? (
              <EmptyState title="Sales did not load" description="Open this page again in a moment." />
            ) : (
              <>
                <dl className="m-0 flex flex-wrap gap-x-8 gap-y-3" aria-live="polite">
                  {[
                    ["Sales", String(data.count)],
                    ["Money received", rupees(data.paid_total)],
                    ["Not paid yet", rupees(data.unpaid_total)],
                    ["Offers given", rupees(data.discount_total)],
                  ].map(([term, value]) => (
                    <div key={term}>
                      <dt className="text-xs text-muted">{term}</dt>
                      <dd className="m-0 text-xl font-bold">{value}</dd>
                    </div>
                  ))}
                </dl>
                {data.results.length === 0 ? (
                  <EmptyState
                    title={filtered ? "No sale matches" : "No sales yet"}
                    description={filtered ? "Change the search or clear it." : "Record your first sale from Record sale."}
                  />
                ) : (
                  <ul className={`m-0 flex list-none flex-col gap-3 p-0 ${isFetching ? "opacity-60" : ""}`}>
                    {data.results.map((sale) => {
                      const next = sale.mechanic
                        ? { name: sale.buyer_name, mechanic: sale.mechanic }
                        : sale.customer_phone
                          ? { name: sale.buyer_name, phone: sale.customer_phone }
                          : null;
                      return (
                        <SaleRow key={sale.id} sale={sale} onBuyer={next && !buyer ? () => showBuyer(next) : undefined} />
                      );
                    })}
                  </ul>
                )}
                {data.pages > 1 && (
                  <div className="flex items-center justify-center gap-4 text-sm">
                    <Button type="button" variant="secondary" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}>
                      Newer
                    </Button>
                    <span>
                      Page {data.page} of {data.pages}
                    </span>
                    <Button type="button" variant="secondary" disabled={data.page >= data.pages} onClick={() => setPage(data.page + 1)}>
                      Older
                    </Button>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </PageSection>
  );
}
