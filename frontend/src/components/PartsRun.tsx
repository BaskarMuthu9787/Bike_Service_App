import { useSnackbar } from "notistack";
import { useMoveCarPartMutation } from "../app/api";
import { apiErrorDetail } from "../lib/apiError";
import { partStatusText } from "../lib/carParts";
import { googleMapsSearchUrl } from "../lib/maps";
import type { Booking, BookingLegAssignment } from "../types";
import { Button } from "./ui";

/** A colleague's trip: go to the showroom, take the parts, bring them to the workshop. */
export default function PartsRun({
  booking,
  assignment,
  onDone,
}: {
  booking: Booking;
  assignment: BookingLegAssignment;
  onDone: () => void;
}) {
  const [move, { isLoading }] = useMoveCarPartMutation();
  const { enqueueSnackbar } = useSnackbar();
  const parts = (booking.car_parts ?? []).filter((p) => p.run === assignment.id);
  const first = parts[0];
  if (!first) return null;
  const active = assignment.status === "active";
  const atShowroom = parts.filter((p) => p.status === "ordered");
  const inHand = parts.filter((p) => p.status === "collected");

  const all = async (step: "collected" | "handed-over", list: typeof parts) => {
    try {
      for (const p of list) await move({ id: booking.id, partId: p.id, step }).unwrap();
      enqueueSnackbar(step === "collected" ? "Saved. Bring the parts to the workshop." : "Run finished. Thank you.", {
        variant: "success",
      });
      if (step === "handed-over") onDone();
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save"), { variant: "error" });
    }
  };

  return (
    <div className="flex flex-col gap-3 text-sm">
      <div>
        <p className="m-0 text-base font-semibold">{first.showroom}</p>
        {first.place?.address && <p className="m-0">{first.place.address}</p>}
        <div className="mt-2 flex flex-wrap gap-2">
          {first.phone && (
            <a href={`tel:${first.phone}`} className="ui-btn ui-btn-secondary text-sm no-underline">
              Call {first.phone}
            </a>
          )}
          {first.place && (
            <a
              href={googleMapsSearchUrl(first.place.lat, first.place.lng)}
              target="_blank"
              rel="noopener noreferrer"
              className="ui-btn ui-btn-secondary text-sm no-underline"
            >
              Open in maps
            </a>
          )}
        </div>
      </div>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {parts.map((p) => (
          <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
            <span>
              {p.name}
              {p.quantity > 1 ? ` × ${p.quantity}` : ""}
              {p.part_number ? `, no. ${p.part_number}` : ""}
            </span>
            <span className="font-medium">{partStatusText(p)}</span>
          </li>
        ))}
      </ul>
      {active && atShowroom.length > 0 && (
        <Button type="button" className="self-start" disabled={isLoading} onClick={() => all("collected", atShowroom)}>
          I have the parts
        </Button>
      )}
      {active && atShowroom.length === 0 && inHand.length > 0 && (
        <Button type="button" className="self-start" disabled={isLoading} onClick={() => all("handed-over", inHand)}>
          Given to the workshop
        </Button>
      )}
    </div>
  );
}
