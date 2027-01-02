import { useState } from "react";
import { useSnackbar } from "notistack";
import { useRegisterMechanicMutation } from "../../app/api";
import { Button, Card, Field, PageHeader } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { roundGpsCoord } from "../../lib/maps";

const CITY_CENTRE = { lat: 13.0827, lng: 80.2707 };

/** First visit of a mechanic: what they repair and where the workshop is. */
export default function RegisterWorkshop({ onDone }: { onDone: () => void }) {
  const [register, { isLoading }] = useRegisterMechanicMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [bike, setBike] = useState(true);
  const [car, setCar] = useState(false);
  const [years, setYears] = useState("3");
  const [place, setPlace] = useState<{ lat: number; lng: number } | null>(null);

  const submit = async () => {
    const at = place ?? CITY_CENTRE;
    const work = bike && car ? "Bike and car" : car ? "Car" : "Two-wheeler";
    try {
      await register({
        experience_years: Math.min(Math.max(Math.round(Number(years) || 0), 0), 50),
        bio: `${work} mechanic in Chennai`,
        specialties: [
          ...(bike ? ["general_service", "breakdown", "puncture"] : []),
          ...(car ? ["periodic_service", "ac_service", "car_breakdown"] : []),
        ],
        service_areas: ["Chennai"],
        service_radius_km: 10,
        base_latitude: at.lat,
        base_longitude: at.lng,
        serves_bike: bike,
        serves_car: car,
      }).unwrap();
      enqueueSnackbar("Profile submitted for approval", { variant: "success" });
      onDone();
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not submit the profile"), { variant: "error" });
    }
  };

  return (
    <div className="max-w-lg space-y-4">
      <PageHeader title="Complete mechanic profile" subtitle="Admin approval is required before you can go online." />
      <Card className="p-5 space-y-4">
        <fieldset className="m-0 border-0 p-0">
          <legend className="mb-2 p-0 font-semibold">What do you repair?</legend>
          <div className="flex gap-6">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={bike} onChange={() => setBike(!bike)} /> Bikes
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={car} onChange={() => setCar(!car)} /> Cars
            </label>
          </div>
        </fieldset>
        <Field id="years" label="Years of experience" type="number" min={0} max={50} value={years} onChange={(e) => setYears(e.target.value)} />
        <div className="space-y-2">
          <p className="m-0 font-semibold">Where is your workshop?</p>
          <p className="m-0 text-sm text-muted">
            Distance and pickup price are counted from here. Press the button while you are at the workshop.
          </p>
          <Button
            type="button"
            variant="secondary"
            onClick={() =>
              navigator.geolocation.getCurrentPosition(
                (pos) => setPlace({ lat: roundGpsCoord(pos.coords.latitude), lng: roundGpsCoord(pos.coords.longitude) }),
                () => enqueueSnackbar("GPS permission denied", { variant: "error" }),
              )
            }
          >
            {place ? "Workshop location saved" : "Use my present location"}
          </Button>
          {!place && <p className="m-0 text-sm text-muted">Without it, the centre of Chennai is used.</p>}
        </div>
        <Button disabled={isLoading || !(bike || car)} onClick={submit}>
          {isLoading ? "Submitting…" : "Submit profile"}
        </Button>
      </Card>
    </div>
  );
}
