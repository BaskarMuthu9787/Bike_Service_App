import { useState } from "react";
import { useSnackbar } from "notistack";
import { useAddShowroomMutation, useShowroomsQuery } from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import { googleMapsDirectionsUrl, roundGpsCoord } from "../lib/maps";
import type { Booking } from "../types";
import LocationMap from "./LocationMap";
import MechanicsMap from "./MechanicsMap";
import { Button, Card, Field } from "./ui";

/** Showrooms of this car's brand around the garage. */
export default function ShowroomMap({ booking, canAdd = false }: { booking: Booking; canAdd?: boolean }) {
  const { data } = useShowroomsQuery(booking.id, { skip: booking.vertical !== "car" });
  const [chosenId, setChosenId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  if (!data?.garage) return null;
  const { brand, garage, showrooms } = data;
  const chosen = showrooms.find((s) => s.id === chosenId);
  const searchUrl = `https://www.google.com/maps/search/${encodeURIComponent(`${brand} spare parts`)}/@${garage.lat},${garage.lng},12z`;

  return (
    <Card className="p-4">
      <h3 className="m-0 font-semibold">{brand} showrooms near the garage</h3>
      <p className="m-0 mt-1 text-sm text-muted">
        {showrooms.length > 0
          ? `${showrooms.length} found within 50 km, nearest first. Call before you go: addresses can change.`
          : `We have no ${brand} showroom within 50 km yet.`}
      </p>
      <div className="mt-3 grid gap-4 md:grid-cols-[1.3fr_1fr]">
        {showrooms.length > 0 && (
          <div className="h-72 overflow-hidden rounded-lg border border-[var(--color-border)]">
            <MechanicsMap
              center={[garage.lat, garage.lng]}
              you={[garage.lat, garage.lng]}
              youText="The garage"
              pinText="See details"
              pins={showrooms.map((s) => ({ id: s.id, name: s.name, summary: `${s.km} km from the garage`, lat: s.lat, lng: s.lng }))}
              selectedId={chosenId}
              onSelect={setChosenId}
            />
          </div>
        )}
        <div className="flex flex-col gap-2">
          <ul className="m-0 flex max-h-72 list-none flex-col gap-2 overflow-y-auto p-0" aria-label={`${brand} showrooms`}>
            {showrooms.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  aria-pressed={s.id === chosenId}
                  onClick={() => setChosenId(s.id === chosenId ? null : s.id)}
                  className={`w-full cursor-pointer rounded-lg border bg-transparent p-3 text-left text-sm text-[var(--color-ink)] ${
                    s.id === chosenId ? "border-[var(--color-leaf)]" : "border-[var(--color-border)]"
                  }`}
                >
                  <span className="flex justify-between gap-2 font-semibold">
                    {s.name} <span className="whitespace-nowrap">{s.km} km</span>
                  </span>
                  {s.has_login && <span className="block font-medium text-[var(--color-leaf)]">Replies in the app</span>}
                  {s.address && <span className="block text-muted">{s.address}</span>}
                  {s.hours && <span className="block text-muted">Open {s.hours}</span>}
                  {s.id === chosenId && s.photo && (
                    <img src={s.photo} alt={`${s.name} from outside`} className="mt-2 h-32 w-full rounded-md object-cover" />
                  )}
                  <span className="block text-muted">
                    Collecting a part: about ₹{s.collect_fee}
                    {s.approximate ? ". Pin is near the street, not exact" : ""}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            {chosen?.phone && (
              <a href={`tel:${chosen.phone}`} className="ui-btn ui-btn-primary text-sm no-underline">
                Call {chosen.phone}
              </a>
            )}
            {chosen && (
              <a
                href={googleMapsDirectionsUrl(garage.lat, garage.lng, chosen.lat, chosen.lng)}
                target="_blank"
                rel="noopener noreferrer"
                className="ui-btn ui-btn-secondary text-sm no-underline"
              >
                Show the way
              </a>
            )}
            <a href={searchUrl} target="_blank" rel="noopener noreferrer" className="ui-btn ui-btn-secondary text-sm no-underline">
              Search more in Google Maps
            </a>
            {canAdd && !adding && (
              <Button type="button" variant="secondary" className="text-sm" onClick={() => setAdding(true)}>
                Add a showroom
              </Button>
            )}
          </div>
        </div>
      </div>
      {adding && <AddShowroom bookingId={booking.id} start={garage} onClose={() => setAdding(false)} />}
    </Card>
  );
}

function AddShowroom({ bookingId, start, onClose }: { bookingId: number; start: { lat: number; lng: number }; onClose: () => void }) {
  const [add, { isLoading }] = useAddShowroomMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [pin, setPin] = useState(start);
  const moved = pin.lat !== start.lat || pin.lng !== start.lng;

  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-[var(--color-border)] pt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field id="new-place-name" label="Showroom name" value={name} onChange={(e) => setName(e.target.value)} />
        <Field id="new-place-phone" label="Phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Field id="new-place-address" label="Address" value={address} onChange={(e) => setAddress(e.target.value)} />
      </div>
      <p className="m-0 text-sm">Click the map where the showroom is. The trip price is counted to this pin.</p>
      <LocationMap
        lat={pin.lat}
        lng={pin.lng}
        centerLabel={moved ? "The showroom" : "Your garage"}
        onChange={(lat, lng) => setPin({ lat: roundGpsCoord(lat), lng: roundGpsCoord(lng) })}
      />
      <div className="flex gap-2">
        <Button
          type="button"
          disabled={isLoading || !name.trim() || !moved}
          onClick={async () => {
            try {
              await add({ id: bookingId, name: name.trim(), phone, address, latitude: pin.lat, longitude: pin.lng }).unwrap();
              enqueueSnackbar("Showroom added. Only your garage sees it.", { variant: "success" });
              onClose();
            } catch (e) {
              enqueueSnackbar(apiErrorDetail(e, "Could not add the showroom"), { variant: "error" });
            }
          }}
        >
          Save showroom
        </Button>
        <Button type="button" variant="secondary" onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
