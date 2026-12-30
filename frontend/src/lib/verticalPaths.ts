import type { ServiceVertical } from "../types";

export function verticalBase(v: ServiceVertical) {
  return v === "bike" ? "/bike" : "/car";
}

export const verticalPaths = {
  dashboard: (v: ServiceVertical) => `${verticalBase(v)}/dashboard`,
  vehicles: (v: ServiceVertical) => (v === "bike" ? `${verticalBase(v)}/bikes` : `${verticalBase(v)}/cars`),
  newBooking: (v: ServiceVertical) => `${verticalBase(v)}/bookings/new`,
  bookings: (v: ServiceVertical) => `${verticalBase(v)}/bookings`,
  payments: (v: ServiceVertical) => `${verticalBase(v)}/payments`,
  parts: (v: ServiceVertical) => `${verticalBase(v)}/parts`,
  choose: () => "/choose-vertical",
};

export function customerHome(v: ServiceVertical | null | undefined) {
  if (v === "car") return verticalPaths.dashboard("car");
  if (v === "bike") return verticalPaths.dashboard("bike");
  return verticalPaths.choose();
}