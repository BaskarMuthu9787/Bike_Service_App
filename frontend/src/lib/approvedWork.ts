import type { Booking } from "../types";

export type BillLine = {
  item_type: "labour" | "part";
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
      const lines: BillLine[] = [
        { item_type: "labour", description: name, quantity: 1, unit_price: Number(o.labour_amount) },
        {
          item_type: "part",
          description: `Parts — ${name}`,
          quantity: 1,
          unit_price: Number(o.parts_amount),
        },
      ];
      return lines.filter((l) => l.unit_price > 0);
    });
}
