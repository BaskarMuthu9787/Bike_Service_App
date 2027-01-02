import type { ServiceVertical } from "../types";

const RATE: Record<ServiceVertical, number> = {
  bike: Number(import.meta.env.VITE_LOGISTICS_RATE_PER_KM) || 4,
  car: Number(import.meta.env.VITE_CAR_LOGISTICS_RATE_PER_KM) || 10,
};
const MINIMUM = Number(import.meta.env.VITE_LOGISTICS_MIN_TRIP_FEE) || 50;

export const tripPriceText = (vertical: ServiceVertical = "bike") =>
  `₹${RATE[vertical]} per road km, at least ₹${MINIMUM} per trip`;
export const TRIP_PRICE_TEXT = tripPriceText();

const byDistance = (km: number, vertical: ServiceVertical) => Math.round(km * RATE[vertical] * 100) / 100;

/** Same rule as the server: one doorstep trip never costs less than the minimum. */
export function tripFee(km: number, vertical: ServiceVertical = "bike"): number {
  return Math.max(byDistance(km, vertical), MINIMUM);
}

/** How a charged fee came about. Older bookings may have been charged below the minimum. */
export function tripFeeDetail(km: number, charged: number, vertical: ServiceVertical = "bike"): string {
  return byDistance(km, vertical) < charged
    ? `${km} km · minimum trip fee`
    : `${km} km × ₹${RATE[vertical]}/km`;
}
