import { useState } from "react";
import { useSnackbar } from "notistack";
import { useSubmitEstimateMutation } from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import { approvedLines } from "../lib/approvedWork";
import { formatRupees } from "../lib/pricePreview";
import type { Booking } from "../types";
import { Button, Field } from "./ui";

type Props = { booking: Booking; onSent: () => void };

/** The first bill starts from what the customer approved. Anything extra is asked for again. */
export default function FinalBillForm({ booking, onSent }: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const [submitEstimate, { isLoading }] = useSubmitEstimateMutation();
  const [labour, setLabour] = useState("");
  const [partName, setPartName] = useState("");
  const [part, setPart] = useState("");

  const approved = approvedLines(booking);
  const approvedSum = approved.reduce((sum, l) => sum + l.unit_price * l.quantity, 0);
  const extraLabour = Math.max(Number(labour) || 0, 0);
  const extraPart = Math.max(Number(part) || 0, 0);
  const extra = extraLabour + extraPart;

  const send = async () => {
    if (extraPart > 0 && !partName.trim()) {
      enqueueSnackbar("Enter the name of the extra part", { variant: "warning" });
      return;
    }
    const items = [...approved];
    if (extraLabour > 0) {
      items.push({
        item_type: "labour",
        description: "Extra labour",
        quantity: 1,
        unit_price: extraLabour,
      });
    }
    if (extraPart > 0) {
      items.push({
        item_type: "part",
        description: partName.trim(),
        quantity: 1,
        unit_price: extraPart,
      });
    }
    try {
      const sent = await submitEstimate({ id: booking.id, items }).unwrap();
      enqueueSnackbar(
        sent.bill_change_pending
          ? "Bill sent — the customer must accept the extra amount before paying"
          : "Bill sent to the customer",
        { variant: "success" },
      );
      onSent();
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not send the bill"), { variant: "error" });
    }
  };

  return (
    <div className="space-y-3">
      <ul className="m-0 list-none p-0 space-y-1 text-sm">
        {approved.map((l) => (
          <li key={`${l.item_type}-${l.description}`} className="flex justify-between gap-3">
            <span>
              {l.description}
              {l.quantity > 1 ? ` × ${l.quantity}` : ""}
            </span>
            <span className="tabular-nums">{formatRupees(l.unit_price * l.quantity)}</span>
          </li>
        ))}
        <li className="flex justify-between gap-3 border-t border-[var(--color-border)] pt-1 font-semibold">
          <span>Approved by the customer</span>
          <span className="tabular-nums">{formatRupees(approvedSum)}</span>
        </li>
      </ul>
      <p className="m-0 text-sm font-medium">Extra work (only if needed)</p>
      <div className="grid sm:grid-cols-3 gap-3">
        <Field
          label="Extra labour ₹"
          type="number"
          min={0}
          value={labour}
          onChange={(e) => setLabour(e.target.value)}
        />
        <Field
          label="Extra part name"
          value={partName}
          onChange={(e) => setPartName(e.target.value)}
        />
        <Field
          label="Extra part ₹"
          type="number"
          min={0}
          value={part}
          onChange={(e) => setPart(e.target.value)}
        />
      </div>
      {extra > 0 && (
        <p className="m-0 text-sm text-amber-800 dark:text-amber-200">
          This is {formatRupees(extra)} more than the customer approved. They must accept the bill
          before they can pay.
        </p>
      )}
      <p className="m-0 text-xs text-muted">Trip fees and GST are added to the total.</p>
      <Button type="button" disabled={isLoading} onClick={send}>
        {isLoading ? "Sending…" : `Send bill (${formatRupees(approvedSum + extra)} + taxes)`}
      </Button>
    </div>
  );
}
