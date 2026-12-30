import { useAppSelector } from "../hooks/redux";
import { ButtonLink, EmptyState } from "./ui";

/** Shown when the booking is not (or no longer) this person's, such as after a finished run. */
export default function BookingUnavailable() {
  const isMechanic = useAppSelector((s) => s.auth.user?.role === "mechanic");
  return (
    <EmptyState
      title="This booking is not open to you"
      description={
        isMechanic
          ? "Your run on it is finished or was given to someone else."
          : "It may belong to another account."
      }
      action={
        <ButtonLink to={isMechanic ? "/mechanic" : "/bookings"}>
          {isMechanic ? "Back to dashboard" : "My bookings"}
        </ButtonLink>
      }
    />
  );
}
