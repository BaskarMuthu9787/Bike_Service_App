import { useState } from "react";
import { useSnackbar } from "notistack";
import { useChangeOrderMutation } from "../../app/api";
import { AddPhoto, PrivatePhoto, showroomPhotoPath } from "../../components/Photos";
import { Button, Card, Field } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { showDate, today } from "../../lib/carParts";
import { formatRupees } from "../../lib/pricePreview";
import type { ShowroomOrder } from "../../types";
import PartFacts from "./PartFacts";

function collector(o: ShowroomOrder): string {
  if (o.collect_by === "delivery") return "Please deliver it to the garage.";
  if (o.collect_by === "customer") return `The car owner collects it and pays you ${formatRupees(o.total)}.`;
  return o.collector ? `${o.collector} from the garage collects it.` : "The garage collects it.";
}

const STATE: Partial<Record<ShowroomOrder["status"], string>> = {
  collected: "Collected",
  arrived: "At the garage",
  cancelled: "Cancelled",
};

export default function OrderCard({ order }: { order: ShowroomOrder }) {
  const [change, { isLoading }] = useChangeOrderMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [date, setDate] = useState("");
  const [bill, setBill] = useState(order.bill_number);
  const open = order.status === "ordered";

  const run = async (action: "ready" | "date" | "bill", body: Record<string, unknown> | undefined, done: string) => {
    try {
      await change({ part: order.part, action, body }).unwrap();
      enqueueSnackbar(done, { variant: "success" });
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save"), { variant: "error" });
    }
  };

  return (
    <Card className="flex flex-col gap-4 p-4">
      <PartFacts item={order} />
      <div className="text-sm">
        <p className="m-0 font-semibold">
          {STATE[order.status] ??
            (order.ready
              ? order.collect_by === "delivery"
                ? "You sent it"
                : "Ready. Waiting to be collected"
              : order.expected_on
                ? `Promised for ${showDate(order.expected_on)}`
                : "Ordered")}
        </p>
        <p className="m-0">
          {formatRupees(order.price)} each, {formatRupees(order.total)} in total
        </p>
        {open && <p className="m-0">{collector(order)}</p>}
      </div>

      {open && !order.ready && (
        <div className="flex flex-wrap items-end gap-2">
          <Button type="button" disabled={isLoading} onClick={() => run("ready", undefined, "The garage was told")}>
            {order.collect_by === "delivery" ? "We sent it" : "Part is ready"}
          </Button>
          <Field id={`late-${order.part}`} label="Delayed? New date" type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} />
          <Button
            type="button"
            variant="secondary"
            disabled={isLoading || !date}
            onClick={() => run("date", { expected_on: date }, "New date sent to the garage and the customer")}
          >
            Save new date
          </Button>
        </div>
      )}

      {order.status !== "cancelled" && (
        <div className="flex flex-wrap items-end gap-3 border-t border-[var(--color-border)] pt-4">
          {order.has_bill_photo && <PrivatePhoto path={showroomPhotoPath(order.part, "bill-photo")} alt={`Bill for ${order.name}`} />}
          <Field id={`bill-${order.part}`} label="Your bill number" value={bill} onChange={(e) => setBill(e.target.value)} />
          <Button
            type="button"
            variant="secondary"
            disabled={isLoading || !bill.trim() || bill.trim() === order.bill_number}
            onClick={() => run("bill", { bill_number: bill.trim() }, "Bill number saved")}
          >
            Save number
          </Button>
          <AddPhoto
            label={order.has_bill_photo ? "Change bill photo" : "Add photo of the bill"}
            busy={isLoading}
            onPick={(photo) => {
              const body = new FormData();
              body.append("photo", photo);
              return change({ part: order.part, action: "bill", body }).unwrap();
            }}
          />
        </div>
      )}
    </Card>
  );
}
