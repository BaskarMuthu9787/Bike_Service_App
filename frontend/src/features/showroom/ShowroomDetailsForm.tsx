import { useState } from "react";
import { useSnackbar } from "notistack";
import { useUpdateShowroomMutation } from "../../app/api";
import LocationMap from "../../components/LocationMap";
import { AddPhoto } from "../../components/Photos";
import { Button, Card, Field } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { roundGpsCoord } from "../../lib/maps";
import type { ShowroomDetails } from "../../types";

/** What garages and car owners see on the map. */
export default function ShowroomDetailsForm({ showroom }: { showroom: ShowroomDetails }) {
  const [update, { isLoading }] = useUpdateShowroomMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [form, setForm] = useState({
    name: showroom.name,
    phone: showroom.phone,
    address: showroom.address,
    hours: showroom.hours,
  });
  const [pin, setPin] = useState({ lat: Number(showroom.latitude), lng: Number(showroom.longitude) });
  const [moved, setMoved] = useState(false);
  const field = (key: keyof typeof form) => ({
    id: `showroom-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });

  const save = async () => {
    const body = new FormData();
    Object.entries(form).forEach(([key, value]) => body.append(key, value.trim()));
    if (moved) {
      body.append("latitude", String(pin.lat));
      body.append("longitude", String(pin.lng));
    }
    try {
      await update(body).unwrap();
      setMoved(false);
      enqueueSnackbar("Saved. Garages see it now.", { variant: "success" });
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save"), { variant: "error" });
    }
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card className="flex flex-col gap-4 p-4">
        {showroom.photo ? (
          <img src={showroom.photo} alt={`${showroom.name} from outside`} className="h-48 w-full rounded-lg object-cover" />
        ) : (
          <p className="m-0 rounded-lg bg-[var(--color-surface-muted)] p-6 text-center text-sm">
            A photo of your entrance helps people find you.
          </p>
        )}
        <div>
          <AddPhoto
            label={showroom.photo ? "Change photo" : "Add photo of the showroom"}
            busy={isLoading}
            onPick={(photo) => {
              const body = new FormData();
              body.append("photo", photo);
              return update(body).unwrap();
            }}
          />
        </div>
        <Field label="Showroom name" {...field("name")} />
        <Field label="Phone for spare parts" type="tel" {...field("phone")} />
        <Field label="Address" {...field("address")} />
        <Field label="Opening hours" placeholder="Mon-Sat, 9 am to 6 pm" maxLength={80} {...field("hours")} />
        <p className="m-0 text-sm text-muted">Brand: {showroom.brand}. An admin can change it.</p>
        <Button type="button" className="self-start" disabled={isLoading || !form.name.trim()} onClick={save}>
          {isLoading ? "Saving…" : "Save details"}
        </Button>
      </Card>
      <Card className="flex flex-col gap-3 p-4">
        <p className="m-0 font-semibold">Place on the map</p>
        <p className="m-0 text-sm text-muted">
          Click the exact place, then press Save details. The garage's trip price is counted to this pin.
          {showroom.approximate && !moved ? " It is only near your street now." : ""}
        </p>
        <LocationMap
          lat={pin.lat}
          lng={pin.lng}
          centerLabel={form.name}
          height="360px"
          onChange={(lat, lng) => {
            setPin({ lat: roundGpsCoord(lat), lng: roundGpsCoord(lng) });
            setMoved(true);
          }}
        />
        {moved && <p className="m-0 text-sm font-medium">New place chosen. Not saved yet.</p>}
      </Card>
    </div>
  );
}
