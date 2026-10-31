/** Google Maps URLs (same pattern as Parts nearby). No API key. */

/** Match backend mechanic location storage (6 decimal places). */
export function roundGpsCoord(value: number) {
  return Math.round(value * 1e6) / 1e6;
}

export function googleMapsSearchUrl(lat: number, lng: number) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

export function googleMapsDirectionsUrl(
  fromLat: number,
  fromLng: number,
  toLat: number,
  toLng: number,
) {
  return `https://www.google.com/maps/dir/?api=1&origin=${fromLat},${fromLng}&destination=${toLat},${toLng}&travelmode=driving`;
}

export function mechanicMapPoint(
  mechanic:
    | {
        base_latitude?: number | null;
        base_longitude?: number | null;
        current_latitude?: number | null;
        current_longitude?: number | null;
      }
    | null
    | undefined,
  serviceMode: "pickup" | "workshop_visit" | string | undefined,
) {
  if (!mechanic) return null;
  const workshop = serviceMode === "workshop_visit";
  const lat = workshop ? mechanic.base_latitude : mechanic.current_latitude;
  const lng = workshop ? mechanic.base_longitude : mechanic.current_longitude;
  if (lat == null || lng == null || Number.isNaN(Number(lat)) || Number.isNaN(Number(lng))) {
    return null;
  }
  return { lat: Number(lat), lng: Number(lng) };
}
