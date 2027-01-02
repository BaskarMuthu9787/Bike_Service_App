import type { Booking, CarPartQuote, CollectBy, GaragePart, ListedCarPart } from "../types";

/** "2027-01-04" as "4 Jan 2027". */
export function showDate(day: string | null | undefined): string {
  if (!day) return "";
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** Today in the browser's own time zone, for date boxes. */
export function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

export const chosenQuote = (part: GaragePart): CarPartQuote | undefined =>
  part.quotes.find((q) => q.id === part.chosen_quote);

/** The customer agreed to exactly the price that is chosen now. */
export const partApproved = (part: GaragePart): boolean =>
  part.decision === "approved" && part.chosen_quote === part.listed_quote && part.collect_by === part.listed_collect_by;

/** Ordered parts the repair is waiting for. */
export function partsOnTheWay(booking: Pick<Booking, "status" | "car_parts">): ListedCarPart[] {
  return booking.status === "in_service" ? (booking.car_parts ?? []).filter((p) => p.status === "ordered" || p.status === "collected") : [];
}

export const partsOfJob = (booking: Pick<Booking, "car_parts">, optionId: number): ListedCarPart[] =>
  (booking.car_parts ?? []).filter((p) => p.repair_option === optionId && p.status !== "cancelled");

export const COLLECT_TEXT: Record<CollectBy, string> = {
  garage: "Our garage collects it",
  customer: "Car owner collects it and pays the showroom",
  delivery: "Showroom delivers it",
};

const PART_STATUS: Record<ListedCarPart["status"], string> = {
  asking: "Not ordered yet",
  ordered: "Ordered",
  collected: "Collected, coming to the garage",
  arrived: "At the garage",
  cancelled: "Cancelled",
};
export function partStatusText(
  part: Pick<ListedCarPart, "status" | "expected_on"> & { ready?: boolean; collect_by?: CollectBy },
): string {
  if (part.status === "ordered" && part.ready) {
    return part.collect_by === "delivery" ? "Sent by the showroom" : "Ready at the showroom";
  }
  return part.status === "ordered" && part.expected_on
    ? `Ordered, expected ${showDate(part.expected_on)}`
    : PART_STATUS[part.status];
}
