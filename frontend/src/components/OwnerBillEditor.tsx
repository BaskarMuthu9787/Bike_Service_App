import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useSnackbar } from "notistack";
import { useAdjustBillMutation } from "../app/api";
import type { Booking, EstimateItem } from "../types";
import { ownerCanEditBill, billEditPhase, billEditPhaseMessage } from "../lib/finalBill";
import type { BookingStatus } from "../types";
import { Button, Field, Card } from "./ui";

type EditableLine = {
  key: string;
  item_type: string;
  description: string;
  quantity: number;
  unit_price: string;
};

type Props = {
  booking: Booking;
  onSaved: () => void;
};

function linesFromBooking(booking: Booking): EditableLine[] {
  const items = booking.estimate_items ?? [];
  if (items.length === 0) {
    return [
      { key: "new-0", item_type: "labour", description: "Labour charges", quantity: 1, unit_price: "0" },
    ];
  }
  return items.map((i: EstimateItem) => ({
    key: `item-${i.id}`,
    item_type: i.item_type,
    description: i.description,
    quantity: i.quantity,
    unit_price: String(i.unit_price),
  }));
}

export default function OwnerBillEditor({ booking, onSaved }: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const [adjustBill, { isLoading }] = useAdjustBillMutation();
  const [lines, setLines] = useState<EditableLine[]>(() => linesFromBooking(booking));
  const [pickupFee, setPickupFee] = useState(String(booking.pickup_fee ?? "0"));
  const [dropFee, setDropFee] = useState(String(booking.drop_fee ?? "0"));
  const [discount, setDiscount] = useState(String(booking.discount_amount ?? "0"));

  const serviceMode = booking.service_mode || (booking.requires_pickup ? "pickup" : "workshop_visit");

  useEffect(() => {
    setLines(linesFromBooking(booking));
    setPickupFee(String(booking.pickup_fee ?? "0"));
    setDropFee(String(booking.drop_fee ?? "0"));
    setDiscount(String(booking.discount_amount ?? "0"));
  }, [booking]);

  if (!ownerCanEditBill(booking.status)) return null;

  const phase = billEditPhase(booking.status as BookingStatus);

  const save = async () => {
    try {
      const updated = await adjustBill({
        id: booking.id,
        items: lines.map((l) => ({
          item_type: l.item_type,
          description: l.description,
          quantity: l.quantity,
          unit_price: Number(l.unit_price) || 0,
        })),
        ...(serviceMode === "pickup"
          ? {
              pickup_fee: Number(pickupFee) || 0,
              drop_fee: Number(dropFee) || 0,
            }
          : {}),
        discount_amount: Number(discount) || 0,
      }).unwrap();
      enqueueSnackbar(
        updated.bill_change_pending
          ? "Bill raised — the customer must accept it before paying"
          : "Bill updated — customer sees new total",
        { variant: "success" },
      );
      onSaved();
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not update bill", { variant: "error" });
    }
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: `new-${prev.length}`,
        item_type: "part",
        description: "Part",
        quantity: 1,
        unit_price: "0",
      },
    ]);
  };

  return (
    <Card className="p-4 space-y-3 border border-dashed border-[var(--color-leaf)]">
      <h3 className="font-semibold text-sm m-0">Owner — edit final bill</h3>
      <p className="text-xs text-muted m-0">{billEditPhaseMessage(phase)}</p>
      <p className="text-xs text-muted m-0">
        Pickup fee, return delivery fee, labour, parts, discount — totals, GST, and platform fee
        recalculate automatically.
      </p>

      <BillLineEditor lines={lines} setLines={setLines} onAddLine={addLine} />

      <BillFeeFields
        serviceMode={serviceMode}
        pickupFee={pickupFee}
        setPickupFee={setPickupFee}
        dropFee={dropFee}
        setDropFee={setDropFee}
        discount={discount}
        setDiscount={setDiscount}
      />

      <Button type="button" disabled={isLoading} onClick={save}>
        {isLoading ? "Saving…" : "Save final bill amounts"}
      </Button>
    </Card>
  );
}

function BillLineEditor({
  lines,
  setLines,
  onAddLine,
}: {
  lines: EditableLine[];
  setLines: Dispatch<SetStateAction<EditableLine[]>>;
  onAddLine: () => void;
}) {
  return (
    <div className="space-y-2">
      {lines.map((line, idx) => (
        <div key={line.key} className="grid sm:grid-cols-12 gap-2 items-end text-sm">
          <div className="sm:col-span-2">
            <label className="text-xs text-muted">Type</label>
            <select
              className="w-full rounded-lg border border-[var(--color-border)] px-2 py-1.5 bg-transparent"
              value={line.item_type}
              onChange={(e) => {
                const v = e.target.value;
                setLines((prev) =>
                  prev.map((l, i) => (i === idx ? { ...l, item_type: v } : l)),
                );
              }}
            >
              <option value="labour">Labour</option>
              <option value="part">Part</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div className="sm:col-span-4">
            <Field
              label="Description"
              value={line.description}
              onChange={(e) => {
                const v = e.target.value;
                setLines((prev) =>
                  prev.map((l, i) => (i === idx ? { ...l, description: v } : l)),
                );
              }}
            />
          </div>
          <div className="sm:col-span-2">
            <Field
              label="Qty"
              type="number"
              value={String(line.quantity)}
              onChange={(e) => {
                const v = Math.max(1, Number(e.target.value) || 1);
                setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, quantity: v } : l)));
              }}
            />
          </div>
          <div className="sm:col-span-2">
            <Field
              label="₹ unit"
              type="number"
              value={line.unit_price}
              onChange={(e) => {
                const v = e.target.value;
                setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, unit_price: v } : l)));
              }}
            />
          </div>
          <div className="sm:col-span-2 flex gap-1">
            <Button
              type="button"
              variant="secondary"
              className="text-xs"
              onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
            >
              Remove
            </Button>
          </div>
        </div>
      ))}
      <Button type="button" variant="secondary" className="text-sm" onClick={onAddLine}>
        Add line
      </Button>
    </div>
  );
}

function BillFeeFields({
  serviceMode,
  pickupFee,
  setPickupFee,
  dropFee,
  setDropFee,
  discount,
  setDiscount,
}: {
  serviceMode: string;
  pickupFee: string;
  setPickupFee: (v: string) => void;
  dropFee: string;
  setDropFee: (v: string) => void;
  discount: string;
  setDiscount: (v: string) => void;
}) {
  return (
    <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--color-border)]">
      {serviceMode === "pickup" && (
        <>
          <Field label="Pickup fee ₹" type="number" value={pickupFee} onChange={(e) => setPickupFee(e.target.value)} />
          <Field label="Return delivery fee ₹" type="number" value={dropFee} onChange={(e) => setDropFee(e.target.value)} />
        </>
      )}
      <Field label="Discount ₹" type="number" value={discount} onChange={(e) => setDiscount(e.target.value)} />
    </div>
  );
}