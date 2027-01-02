import { Card } from "./ui";
import type { Booking, ServiceVertical } from "../types";

type FieldRunner = NonNullable<Booking["field_runner"]>;

type Props = {
  runner: FieldRunner;
  bookingStatus: string;
  tripShareUrl?: string | null;
  vertical?: ServiceVertical;
};

export default function BookingFieldRunner({ runner, bookingStatus, tripShareUrl, vertical = "bike" }: Props) {
  const onTrip =
    runner.is_on_trip ||
    bookingStatus === "on_the_way" ||
    bookingStatus === "on_the_way_to_workshop" ||
    bookingStatus === "return_on_the_way";
  const legLabel = runner.leg === "return" ? "return delivery" : `${vertical} pickup`;

  return (
    <Card className="p-4 space-y-2 border border-[var(--color-amber)]/40 bg-[var(--color-surface-muted)]/50">
      <p className="text-xs font-semibold text-[var(--color-amber)] m-0">
        Workshop pickup team
      </p>
      <p className="text-sm font-medium m-0">
        <strong>{runner.name}</strong>
        {runner.workshop_name ? (
          <>
            {" "}
            from <strong>{runner.workshop_name}</strong>
          </>
        ) : null}{" "}
        is your contact for <strong>{legLabel}</strong>.
      </p>
      {runner.phone ? (
        <p className="text-xs text-muted m-0">
          Phone:{" "}
          <a href={`tel:${runner.phone}`} className="font-semibold text-[var(--color-leaf)] no-underline">
            {runner.phone}
          </a>
        </p>
      ) : null}
      {onTrip && !tripShareUrl && bookingStatus === "on_the_way" ? (
        <p className="text-xs text-muted m-0">
          They are on the way to you. Live Google Maps tracking appears below as soon as they share their route.
        </p>
      ) : null}
      {bookingStatus === "on_the_way_to_workshop" ? (
        <p className="text-xs text-muted m-0">Your {vertical} is on the way to the workshop. Service starts when they check in.</p>
      ) : null}
      {bookingStatus === "return_from_workshop" ? (
        <p className="text-xs text-muted m-0">Return runner is collecting your {vertical} from the workshop.</p>
      ) : null}
      {bookingStatus === "return_delivered" ? (
        <p className="text-xs text-[var(--color-leaf)] font-medium m-0">{vertical === "car" ? "Car" : "Bike"} handed over — booking will close shortly.</p>
      ) : null}
      {tripShareUrl ? (
        <p className="text-xs text-[var(--color-leaf)] font-medium m-0">
          Live route shared — use Track on Google Maps below.
        </p>
      ) : null}
    </Card>
  );
}