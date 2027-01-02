import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMyShowroomQuery, useShowroomOrdersQuery, useShowroomRequestsQuery } from "../../app/api";
import LoadError from "../../components/LoadError";
import { Button, Card, EmptyState, LoadingState, PageHeader } from "../../components/ui";
import JoinShowroom from "./JoinShowroom";
import OrderCard from "./OrderCard";
import RequestCard from "./RequestCard";
import ShowroomDetailsForm from "./ShowroomDetailsForm";

const TABS = ["requests", "orders", "details"] as const;
type Tab = (typeof TABS)[number];

/** The showroom's own page: answer garages, prepare orders, keep the details right. */
export default function ShowroomPortal() {
  const { data: mine, isLoading, isError, refetch } = useMyShowroomQuery();
  const approved = mine?.approval_status === "approved";
  const live = { skip: !approved, pollingInterval: 30000 };
  const { data: requests = [] } = useShowroomRequestsQuery(undefined, live);
  const { data: orders = [] } = useShowroomOrdersQuery(undefined, live);
  const [params, setParams] = useSearchParams();
  const [again, setAgain] = useState(false);
  const wanted = params.get("tab") as Tab;
  const tab: Tab = TABS.includes(wanted) ? wanted : "requests";

  if (isLoading) return <LoadingState label="Loading your showroom" />;
  if (isError || !mine) return <LoadError onRetry={refetch} />;
  if (!mine.approval_status || again) return <JoinShowroom onDone={() => setAgain(false)} />;

  if (!approved) {
    const pending = mine.approval_status === "pending";
    return (
      <div className="max-w-lg space-y-4">
        <PageHeader title={mine.showroom?.name ?? "Your showroom"} subtitle={mine.showroom?.address} />
        <Card className="p-5 space-y-3">
          <p className="m-0 font-semibold">{pending ? "Waiting for approval" : "Not approved"}</p>
          <p className="m-0 text-sm">
            {pending
              ? "An admin checks that you work at this showroom. You will get an alert here."
              : `Reason: ${mine.rejection_reason}`}
          </p>
          {!pending && (
            <Button type="button" onClick={() => setAgain(true)}>
              Send again
            </Button>
          )}
        </Card>
      </div>
    );
  }

  const waiting = requests.filter((r) => r.status === "waiting" && r.can_change);
  const answered = requests.filter((r) => !waiting.includes(r));
  const open = orders.filter((o) => o.status === "ordered");
  const past = orders.filter((o) => o.status !== "ordered");
  const label: Record<Tab, string> = {
    requests: `Part requests${waiting.length ? ` (${waiting.length})` : ""}`,
    orders: `Orders${open.length ? ` (${open.length})` : ""}`,
    details: "My showroom",
  };

  return (
    <div className="page-stack">
      <PageHeader title={mine.showroom!.name} subtitle={`${mine.showroom!.brand} showroom`} />
      <nav className="flex flex-wrap gap-2" aria-label="Showroom sections">
        {TABS.map((key) => (
          <button
            key={key}
            type="button"
            aria-current={tab === key ? "page" : undefined}
            onClick={() => setParams({ tab: key })}
            className={`cursor-pointer rounded-full border px-4 py-2 text-sm font-semibold ${
              tab === key
                ? "border-[var(--color-forest)] bg-[var(--color-forest)] text-white"
                : "border-[var(--color-border)] bg-[var(--color-surface)] text-[var(--color-ink)]"
            }`}
          >
            {label[key]}
          </button>
        ))}
      </nav>

      {tab === "requests" && (
        <>
          {waiting.length === 0 && (
            <EmptyState title="No request is waiting" description="When a garage needs a part, it shows here and you get an alert." />
          )}
          {waiting.map((r) => (
            <RequestCard key={r.id} request={r} />
          ))}
          {answered.length > 0 && <h2 className="m-0 mt-2 text-lg font-bold">Already answered</h2>}
          {answered.map((r) => (
            <RequestCard key={r.id} request={r} />
          ))}
        </>
      )}
      {tab === "orders" && (
        <>
          {orders.length === 0 && <EmptyState title="No orders yet" description="A garage orders after its customer agrees to your price." />}
          {open.map((o) => (
            <OrderCard key={o.part} order={o} />
          ))}
          {past.length > 0 && <h2 className="m-0 mt-2 text-lg font-bold">Finished</h2>}
          {past.map((o) => (
            <OrderCard key={o.part} order={o} />
          ))}
        </>
      )}
      {tab === "details" && <ShowroomDetailsForm key={mine.showroom!.id} showroom={mine.showroom!} />}
    </div>
  );
}
