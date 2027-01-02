import { useSnackbar } from "notistack";
import { useSetMechanicVehiclesMutation } from "../../app/api";
import { Card } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import type { MechanicProfile } from "../../types";

/** What this workshop repairs. A new kind waits for the admin once the workshop is approved. */
export default function VehiclesCard({ profile }: { profile: MechanicProfile }) {
  const [save, { isLoading }] = useSetMechanicVehiclesMutation();
  const { enqueueSnackbar } = useSnackbar();
  const bike = profile.serves_bike !== false;
  const car = Boolean(profile.serves_car);

  const set = async (next: { bike: boolean; car: boolean }) => {
    try {
      const saved = await save(next).unwrap();
      enqueueSnackbar(saved.requested_vehicle ? "Sent to the admin for approval" : "Saved", { variant: "success" });
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save"), { variant: "error" });
    }
  };

  return (
    <Card className="p-4 space-y-2">
      <p className="m-0 text-sm font-semibold">What do you repair?</p>
      <div className="flex flex-wrap gap-5 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={bike || profile.requested_vehicle === "bike"}
            disabled={isLoading}
            onChange={() => set({ bike: !(bike || profile.requested_vehicle === "bike"), car })}
          />
          Bikes
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={car || profile.requested_vehicle === "car"}
            disabled={isLoading}
            onChange={() => set({ bike, car: !(car || profile.requested_vehicle === "car") })}
          />
          Cars
        </label>
      </div>
      {profile.requested_vehicle && (
        <p role="status" className="m-0 text-sm font-medium text-[var(--color-leaf)]">
          Waiting for the admin to approve {profile.requested_vehicle} service.
        </p>
      )}
    </Card>
  );
}
