import { useState } from "react";
import { useSnackbar } from "notistack";
import { useJoinShowroomMutation, useShowroomChoicesQuery } from "../../app/api";
import LocationMap from "../../components/LocationMap";
import { Button, Card, Field, PageHeader, SelectField } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { roundGpsCoord } from "../../lib/maps";

const BRANDS = [
  "Audi", "BMW", "Citroen", "Ford", "Honda", "Hyundai", "Jeep", "Kia", "Mahindra", "Maruti Suzuki", "Mercedes-Benz",
  "MG", "Mini", "Mitsubishi", "Nissan", "Renault", "Rolls-Royce", "Skoda", "Tata", "Toyota", "Volkswagen", "Volvo",
];
const CITY = { lat: 13.0827, lng: 80.2707 };

/** First visit: choose the showroom from our map, or add it. An admin checks it. */
export default function JoinShowroom({ onDone }: { onDone: () => void }) {
  const [join, { isLoading }] = useJoinShowroomMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [brand, setBrand] = useState("");
  const [choice, setChoice] = useState("");
  const { data: known = [] } = useShowroomChoicesQuery(brand, { skip: !brand });
  const [form, setForm] = useState({ name: "", phone: "", address: "", hours: "" });
  const [pin, setPin] = useState(CITY);
  const isNew = choice === "new" || (Boolean(brand) && known.length === 0);
  const placed = pin.lat !== CITY.lat || pin.lng !== CITY.lng;
  const ready = isNew ? form.name.trim() && form.phone.trim() && form.address.trim() && placed : choice;
  const field = (key: keyof typeof form) => ({
    id: `new-${key}`,
    value: form[key],
    onChange: (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value }),
  });

  const send = async () => {
    try {
      await join(isNew ? { ...form, brand, latitude: pin.lat, longitude: pin.lng } : { showroom: Number(choice) }).unwrap();
      enqueueSnackbar("Sent to the admin for approval", { variant: "success" });
      onDone();
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not send"), { variant: "error" });
    }
  };

  return (
    <div className="max-w-xl space-y-4">
      <PageHeader title="Your showroom" subtitle="Garages near you will ask you for spare parts here." />
      <Card className="flex flex-col gap-4 p-5">
        <SelectField
          id="join-brand"
          label="Car brand"
          value={brand}
          onChange={(e) => {
            setBrand(e.target.value);
            setChoice("");
          }}
        >
          <option value="">Choose</option>
          {BRANDS.map((b) => (
            <option key={b}>{b}</option>
          ))}
        </SelectField>
        {brand && known.length > 0 && (
          <SelectField id="join-place" label="Showroom" value={choice} onChange={(e) => setChoice(e.target.value)}>
            <option value="">Choose</option>
            {known.map((k) => (
              <option key={k.id} value={k.id}>
                {k.address ? `${k.name}, ${k.address}` : k.name}
              </option>
            ))}
            <option value="new">It is not in this list</option>
          </SelectField>
        )}
        {isNew && (
          <>
            <Field label="Showroom name" {...field("name")} />
            <Field label="Phone for spare parts" type="tel" {...field("phone")} />
            <Field label="Address" {...field("address")} />
            <Field label="Opening hours" placeholder="Mon-Sat, 9 am to 6 pm" maxLength={80} {...field("hours")} />
            <p className="m-0 text-sm">Click the map where your showroom is.</p>
            <LocationMap
              lat={pin.lat}
              lng={pin.lng}
              centerLabel={placed ? "Your showroom" : "Chennai"}
              onChange={(lat, lng) => setPin({ lat: roundGpsCoord(lat), lng: roundGpsCoord(lng) })}
            />
          </>
        )}
        <Button type="button" className="self-start" disabled={isLoading || !ready} onClick={send}>
          {isLoading ? "Sending…" : "Send for approval"}
        </Button>
      </Card>
    </div>
  );
}
