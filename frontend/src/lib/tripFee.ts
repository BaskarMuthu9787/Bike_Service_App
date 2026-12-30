const RATE = Number(import.meta.env.VITE_LOGISTICS_RATE_PER_KM) || 4;
const MINIMUM = Number(import.meta.env.VITE_LOGISTICS_MIN_TRIP_FEE) || 50;

export const TRIP_PRICE_TEXT = `₹${RATE} per road km, at least ₹${MINIMUM} per trip`;

/** Same rule as the server: one doorstep trip never costs less than the minimum. */
export function tripFee(km: number): number {
  return Math.max(Math.round(km * RATE * 100) / 100, MINIMUM);
}

/** How a charged fee came about. Older bookings may have been charged below the minimum. */
export function tripFeeDetail(km: number, charged: number): string {
  const byDistance = Math.round(km * RATE * 100) / 100;
  return byDistance < charged
    ? `${km} km · minimum trip fee`
    : `${km} km × ₹${RATE}/km`;
}
