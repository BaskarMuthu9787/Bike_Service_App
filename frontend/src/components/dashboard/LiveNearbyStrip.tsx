import { Link } from "react-router-dom";
import LocationMap from "../LocationMap";
import { ButtonLink } from "../ui";
import type { MechanicProfile } from "../../types";

type LiveNearbyStripProps = {
  lat: number;
  lng: number;
  nearby: MechanicProfile[];
  isCar: boolean;
  newBookingPath: string;
  mechanicsAnchorId?: string;
};

export default function LiveNearbyStrip({
  lat,
  lng,
  nearby,
  isCar,
  newBookingPath,
  mechanicsAnchorId = "dashboard-mechanics",
}: LiveNearbyStripProps) {
  const withCoords = nearby.filter((m) => m.current_latitude && m.current_longitude);
  const closest = nearby[0];
  const count = nearby.length;

  return (
    <section className="dash-live-strip" aria-label={isCar ? "Garages nearby" : "Mechanics nearby"}>
      <div className="dash-live-strip-map">
        <LocationMap
          lat={lat}
          lng={lng}
          height="100%"
          markers={withCoords.map((m) => ({
            lat: Number(m.current_latitude),
            lng: Number(m.current_longitude),
            label: `${m.user.full_name} · ${m.distance_km} km`,
          }))}
        />
      </div>
      <div className="dash-live-strip-meta">
        <p className="text-xs font-bold uppercase tracking-wide text-[var(--color-leaf)]">
          Live nearby
        </p>
        {count === 0 ? (
          <p className="text-sm mt-1 opacity-75">
            {isCar
              ? "No workshops online in range — try again shortly."
              : "No mechanics online right now — we'll notify when one is available."}
          </p>
        ) : (
          <>
            <p className="font-display text-lg font-semibold mt-1">
              {count} {isCar ? (count === 1 ? "garage" : "garages") : count === 1 ? "mechanic" : "mechanics"}{" "}
              online
            </p>
            {closest && (
              <p className="text-sm opacity-75 mt-0.5">
                Closest: <span className="font-semibold">{closest.user.full_name}</span>
                {closest.distance_km != null && ` · ${closest.distance_km} km`}
                {closest.rating_avg != null && (
                  <span className="text-[var(--color-amber)]"> · ★ {closest.rating_avg}</span>
                )}
              </p>
            )}
          </>
        )}
        <div className="flex flex-wrap gap-2 mt-3">
          {closest && (
            <ButtonLink to={`${newBookingPath}?mechanic=${closest.id}`} variant="primary" className="text-sm">
              {isCar ? "Book nearest garage" : "Book nearest mechanic"}
            </ButtonLink>
          )}
          <Link
            to={`#${mechanicsAnchorId}`}
            className="ui-btn ui-btn-secondary text-sm"
          >
            See full list
          </Link>
        </div>
      </div>
    </section>
  );
}