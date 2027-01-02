import { useMemo, useState } from "react";
import { useMechanicReviewsQuery, useNearbyMechanicsQuery } from "../../app/api";
import type { ServiceVertical } from "../../types";
import { kmBetween, shopPlace } from "../../lib/mapPins";
import { jobsText, ratingText } from "../../lib/numberPlate";
import { verticalPaths } from "../../lib/verticalPaths";
import MechanicsMap from "../MechanicsMap";
import { ButtonLink, Card } from "../ui";

export default function NearbyMechanics({
  lat,
  lng,
  hasSavedLocation,
  vertical,
}: {
  lat: number;
  lng: number;
  hasSavedLocation: boolean;
  vertical: ServiceVertical;
}) {
  const isCar = vertical === "car";
  const { data: nearby = [] } = useNearbyMechanicsQuery({ lat, lng, vertical }, { pollingInterval: 30000 });
  const [selectedId, setSelectedId] = useState<number | null>(null);

  const shops = useMemo(
    () =>
      nearby
        .map((m) => {
          const place = shopPlace(m);
          return { ...m, place, shopKm: place && kmBetween({ lat, lng }, place) };
        })
        .sort((a, b) => (a.shopKm ?? Infinity) - (b.shopKm ?? Infinity)),
    [nearby, lat, lng],
  );
  const pins = useMemo(
    () =>
      shops.flatMap((m) =>
        m.place
          ? [
              {
                id: m.id,
                name: m.user.full_name,
                summary: [ratingText(m.rating_avg, m.rating_count), jobsText(m.jobs_completed)]
                  .filter(Boolean)
                  .join(", "),
                ...m.place,
              },
            ]
          : [],
      ),
    [shops],
  );

  const selected = shops.find((m) => m.id === selectedId);
  const { data: reviews = [], isFetching, isError } = useMechanicReviewsQuery(selected?.id ?? 0, {
    skip: !selected,
  });
  const distance = (km: number | null) => (km == null ? "" : `${km.toFixed(1)} km`);

  return (
    <Card className="flex flex-1 flex-col overflow-hidden p-0">
      {/* The map grows to the bottom of the bookings list, and never gets smaller than 200px. */}
      <div className="relative min-h-[200px] flex-1">
        <div className="absolute inset-0 overflow-hidden rounded-xl">
          <MechanicsMap
            center={[lat, lng]}
            you={hasSavedLocation ? [lat, lng] : undefined}
            pins={pins}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
          />
        </div>
      </div>

      {selected ? (
        <div className="flex flex-col gap-3 p-4" aria-live="polite">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h3 className="m-0 text-lg font-bold">{selected.user.full_name}</h3>
              <p className="m-0 text-sm text-muted">
                {[
                  selected.shopKm != null && `Shop is ${distance(selected.shopKm)} away`,
                  selected.experience_years > 0 &&
                    `${selected.experience_years} year${selected.experience_years === 1 ? "" : "s"} of experience`,
                ]
                  .filter(Boolean)
                  .join(", ")}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="shrink-0 cursor-pointer border-0 bg-transparent p-0 font-semibold text-[var(--color-leaf)] underline underline-offset-4"
            >
              Show all
            </button>
          </div>

          <dl className="m-0 flex gap-8">
            <div>
              <dt className="text-sm text-muted">Jobs done</dt>
              <dd className="m-0 text-2xl font-bold">{selected.jobs_completed}</dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Rating</dt>
              <dd className="m-0 text-2xl font-bold">
                {selected.rating_count ? `★ ${Number(selected.rating_avg).toFixed(1)}` : "New"}
              </dd>
            </div>
            <div>
              <dt className="text-sm text-muted">Customers rated</dt>
              <dd className="m-0 text-2xl font-bold">{selected.rating_count}</dd>
            </div>
          </dl>

          {isFetching ? (
            <p className="m-0 text-sm text-muted">Loading reviews…</p>
          ) : isError ? (
            <p className="m-0 text-sm text-muted">Reviews did not load. Choose the name again in a moment.</p>
          ) : reviews.length === 0 ? (
            <p className="m-0 text-sm text-muted">No reviews yet for this {isCar ? "garage" : "mechanic"}.</p>
          ) : (
            <ul className="m-0 flex max-h-36 list-none flex-col gap-2 overflow-y-auto p-0" aria-label="Reviews">
              {reviews.map((r) => (
                <li key={r.id} className="shrink-0 rounded-lg border border-[var(--color-border)] px-3 py-2">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="font-semibold">{r.customer_name || "Customer"}</span>
                    <span aria-label={`${r.rating} out of 5`}>{"★".repeat(r.rating)}</span>
                  </div>
                  {r.comment && <p className="m-0 mt-1 text-sm">{r.comment}</p>}
                </li>
              ))}
            </ul>
          )}

          <ButtonLink to={`${verticalPaths.newBooking(vertical)}?mechanic=${selected.id}`} className="w-full text-sm">
            {isCar ? "Request this garage" : "Request this mechanic"}
          </ButtonLink>
        </div>
      ) : shops.length > 0 ? (
        <ul className="m-0 max-h-[204px] list-none divide-y divide-[var(--color-border)] overflow-y-auto p-0">
          {shops.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                onClick={() => setSelectedId(m.id)}
                className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-4 py-3 text-left hover:bg-[var(--color-border)]/30"
              >
                <span>
                  <span className="block font-semibold">{m.user.full_name}</span>
                  <span className="block text-sm text-muted">
                    {[ratingText(m.rating_avg, m.rating_count), jobsText(m.jobs_completed)].filter(Boolean).join(", ")}
                  </span>
                </span>
                <span className="shrink-0 font-bold">{distance(m.shopKm)}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="m-0 px-4 py-4 text-sm text-muted">
          {isCar
            ? "No garage is online nearby right now. You can still start a booking and check again."
            : "No mechanic is online nearby right now. You can still start a booking and check again."}
        </p>
      )}
    </Card>
  );
}
