import type { MechanicProfile } from "../types";

/** The shop's own place. A mechanic who has not saved one is shown where he is now. */
export function shopPlace(m: MechanicProfile): { lat: number; lng: number } | null {
  const [lat, lng] =
    m.base_latitude && m.base_longitude
      ? [m.base_latitude, m.base_longitude]
      : [m.current_latitude, m.current_longitude];
  return lat && lng ? { lat: Number(lat), lng: Number(lng) } : null;
}

/** Straight-line distance. */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Shops at (almost) the same place would hide each other, so their pins stand side by side. */
export function pinShifts(pins: { id: number; lat: number; lng: number }[], width: number): Map<number, number> {
  const NEAR = 0.0005; // about 50 metres
  const groups: { id: number; lat: number; lng: number }[][] = [];
  for (const pin of pins) {
    const group = groups.find(
      ([first]) => Math.abs(first.lat - pin.lat) < NEAR && Math.abs(first.lng - pin.lng) < NEAR,
    );
    if (group) group.push(pin);
    else groups.push([pin]);
  }
  const shifts = new Map<number, number>();
  for (const group of groups) {
    group.forEach((pin, i) => shifts.set(pin.id, (i - (group.length - 1) / 2) * width));
  }
  return shifts;
}
