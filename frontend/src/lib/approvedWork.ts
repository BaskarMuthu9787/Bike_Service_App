import { partsOfJob } from "./carParts";
import type { Booking } from "../types";

export type BillLine = {
  item_type: "labour" | "part" | "other";
  description: string;
  quantity: number;
  unit_price: number;
};

/** One bill line per approved amount, the same way the server builds them. */
export function approvedLines(booking: Booking): BillLine[] {
  return (booking.repair_options ?? [])
    .filter((o) => o.customer_decision === "approved")
    .flatMap((o) => {
      const name = o.display_label || o.description || o.work_type;
      const showroom = partsOfJob(booking, o.id).flatMap((p): BillLine[] => [
        {
          item_type: "part",
          description: p.bill_description,
          quantity: p.quantity,
          // A car owner who collects the part pays the showroom, not the garage.
          unit_price: p.collect_by === "customer" ? 0 : Number(p.bill_price),
        },
        { item_type: "other", description: p.trip_description, quantity: 1, unit_price: Number(p.collect_fee) },
      ]);
      const showroomSum = showroom.reduce((sum, l) => sum + l.unit_price * l.quantity, 0);
      const lines: BillLine[] = [
        { item_type: "labour", description: name, quantity: 1, unit_price: Number(o.labour_amount) },
        ...showroom,
        {
          item_type: "part",
          description: `Parts — ${name}`,
          quantity: 1,
          unit_price: Math.round((Number(o.parts_amount) - showroomSum) * 100) / 100,
        },
      ];
      return lines.filter((l) => l.unit_price > 0);
    });
}
