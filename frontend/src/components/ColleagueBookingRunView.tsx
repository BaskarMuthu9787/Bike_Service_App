import { useNavigate } from "react-router-dom";
import { useSnackbar } from "notistack";
import { apiErrorDetail } from "../lib/apiError";
import type { Booking, BookingLegAssignment } from "../types";
import {
  colleagueNextAction,
  colleaguePayoutHint,
  colleagueRunTitle,
  colleagueStepIndex,
  colleagueStepLabels,
} from "../lib/colleagueLegSteps";
import { googleMapsSearchUrl } from "../lib/maps";
import BookingTripShare from "./BookingTripShare";
import { handoverPending } from "../lib/handover";
import BookingJobAttachments from "./BookingJobAttachments";
import HandoverPanel from "./HandoverPanel";
import PartsRun from "./PartsRun";
import { Button, Card, PageHeader, Stepper } from "./ui";

type Props = {
  booking: Booking;
  assignment: BookingLegAssignment;
  tripShareUrl?: string;
  onRefetch: () => void;
  onRespondLeg: (action: "accept" | "decline") => Promise<void>;
  onUpdateStatus: (status: string) => Promise<void>;
  respondingLeg: boolean;
  updating: boolean;
};

export default function ColleagueBookingRunView({
  booking,
  assignment,
  tripShareUrl,
  onRefetch,
  onRespondLeg,
  onUpdateStatus,
  respondingLeg,
  updating,
}: Props) {
  const { enqueueSnackbar } = useSnackbar();
  const navigate = useNavigate();
  const status = booking.status;
  const contact = booking.customer_contact;
  const photos = (booking.media ?? []).filter((m) => m.media_type === "issue");

  const respond = async (answer: "accept" | "decline") => {
    try {
      await onRespondLeg(answer);
      if (answer === "decline") {
        enqueueSnackbar("Run declined — the workshop was told", { variant: "info" });
        navigate("/mechanic");
      }
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save your answer"), { variant: "error" });
    }
  };
  const partsRun = assignment.leg === "parts_collect";
  const labels = colleagueStepLabels(assignment.leg);
  const stepIdx = colleagueStepIndex(assignment.leg, status);
  const runDone = assignment.status === "completed";
  const action =
    assignment.status === "active" && !partsRun ? colleagueNextAction(assignment.leg, status) : undefined;

  const bikeLine = booking.bike_detail
    ? `${booking.bike_detail.brand} ${booking.bike_detail.model} (${booking.bike_detail.registration_number})`
    : booking.car_detail
      ? `${booking.car_detail.brand} ${booking.car_detail.model}`
      : "Vehicle";

  const customerPin =
    booking.latitude != null && booking.longitude != null
      ? { lat: Number(booking.latitude), lng: Number(booking.longitude) }
      : null;

  const dropPin =
    booking.drop_latitude != null && booking.drop_longitude != null
      ? { lat: Number(booking.drop_latitude), lng: Number(booking.drop_longitude) }
      : null;

  return (
    <div className="grid min-w-0 max-w-full gap-6 lg:grid-cols-1">
      <div className="space-y-4">
        <PageHeader
          title={booking.booking_number}
          subtitle={colleagueRunTitle(assignment.leg)}
        />

        {assignment.status === "pending" && (
          <Card className="p-4 space-y-3">
            {assignment.expected_payout && (
              <p className="font-display text-xl font-semibold m-0 text-[var(--color-forest)]">
                You earn at least ₹{assignment.expected_payout}
              </p>
            )}
            <p className="text-sm m-0">
              <strong>New run for you:</strong> {assignment.leg_label}. You only need to complete this
              run — not repair, billing, or full job status.
            </p>
            {partsRun && <PartsRun booking={booking} assignment={assignment} onDone={() => {}} />}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={respondingLeg}
                onClick={() => respond("accept")}
              >
                {respondingLeg ? "…" : "Accept run"}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={respondingLeg}
                onClick={() => respond("decline")}
              >
                Decline
              </Button>
            </div>
          </Card>
        )}

        {(assignment.status === "active" || runDone) && (
          <Card className="p-4">
            <p className="text-xs font-bold text-[var(--color-leaf)] mb-2">
              Your steps
            </p>
            {partsRun ? (
              <PartsRun booking={booking} assignment={assignment} onDone={() => navigate("/mechanic")} />
            ) : (
              <Stepper
                steps={[...labels]}
                current={runDone ? labels.length : Math.min(stepIdx, labels.length - 1)}
                expandable
              />
            )}
            {!runDone && assignment.expected_payout && (
              <p className="text-sm font-semibold text-[var(--color-forest)] mt-3 mb-0">
                You earn at least ₹{assignment.expected_payout} for this run
              </p>
            )}
            {runDone && (
              <p className="text-sm font-semibold text-[var(--color-forest)] mt-3 mb-0">
                {colleaguePayoutHint(assignment)}
              </p>
            )}
          </Card>
        )}

        <Card className="p-4 space-y-2 text-sm">
          <p className="m-0">
            <strong>Vehicle:</strong> {bikeLine}
          </p>
          {contact && (
            <p className="m-0">
              <strong>Customer:</strong> {contact.name}
              {contact.phone ? (
                <>
                  {" · "}
                  <a href={`tel:${contact.phone}`} className="font-semibold text-[var(--color-leaf)]">
                    Call {contact.phone}
                  </a>
                </>
              ) : (
                assignment.status === "pending" && (
                  <span className="text-muted"> · phone shows after you accept</span>
                )
              )}
            </p>
          )}
          {booking.issue_description && (
            <p className="m-0">
              <strong>Problem:</strong> {booking.issue_description}
            </p>
          )}
          {assignment.leg === "pickup_inbound" && (
            <>
              <p className="m-0">
                <strong>Customer location:</strong> {booking.address_line}, {booking.city}
              </p>
              {customerPin && (
                <a
                  href={googleMapsSearchUrl(customerPin.lat, customerPin.lng)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-[var(--color-leaf)]"
                >
                  Open customer in Maps →
                </a>
              )}
            </>
          )}
          {assignment.leg === "return_outbound" && (
            <>
              <p className="m-0">
                <strong>Deliver to:</strong>{" "}
                {booking.drop_mode === "return_to_custom"
                  ? `${booking.drop_address_line || "—"}, ${booking.drop_city || booking.city}`
                  : `${booking.address_line}, ${booking.city}`}
              </p>
              {booking.drop_mode === "return_to_custom" && booking.drop_contact_name && (
                <p className="m-0">
                  <strong>Hand over to:</strong> {booking.drop_contact_name}
                  {booking.drop_contact_phone && (
                    <>
                      {" · "}
                      <a
                        href={`tel:${booking.drop_contact_phone}`}
                        className="font-semibold text-[var(--color-leaf)]"
                      >
                        Call {booking.drop_contact_phone}
                      </a>
                    </>
                  )}
                </p>
              )}
              {(dropPin || customerPin) && (
                <a
                  href={googleMapsSearchUrl(
                    (dropPin ?? customerPin)!.lat,
                    (dropPin ?? customerPin)!.lng,
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-xs font-semibold text-[var(--color-leaf)]"
                >
                  Open drop location in Maps →
                </a>
              )}
            </>
          )}
        </Card>

        {!runDone && photos.length > 0 && (
          <BookingJobAttachments bookingId={booking.id} media={photos} />
        )}

        {assignment.status === "active" && !action && !partsRun && (
          <Card className="p-4 text-sm">
            <p className="m-0">
              You accepted this run. Your first step appears here when the workshop owner taps{" "}
              <strong>Start return delivery</strong>.
            </p>
          </Card>
        )}

        {assignment.status === "active" &&
          (status === "on_the_way" || status === "return_on_the_way") && (
            <BookingTripShare
              booking={booking}
              role="mechanic"
              tripShareUrl={tripShareUrl}
              onShared={onRefetch}
            />
          )}

        {assignment.status === "active" && (
          <HandoverPanel booking={booking} onChanged={onRefetch} />
        )}

        {action && !handoverPending(booking) && (
          <Card className="p-4">
            <Button
              type="button"
              disabled={updating}
              className="w-full sm:w-auto"
              onClick={async () => {
                try {
                  await onUpdateStatus(action.next);
                  enqueueSnackbar(action.label, { variant: "success" });
                  if (action.next === "on_the_way" || action.next === "return_on_the_way") {
                    enqueueSnackbar("Share your trip so the customer can track you", {
                      variant: "info",
                    });
                  }
                  if (action.next === "in_service" || action.next === "return_delivered") {
                    enqueueSnackbar("Run finished — thank you", { variant: "success" });
                    navigate("/mechanic");
                    return;
                  }
                  onRefetch();
                } catch (e: unknown) {
                  const detail = (e as { data?: { detail?: string } })?.data?.detail;
                  enqueueSnackbar(detail || "Could not update", { variant: "error" });
                }
              }}
            >
              {updating ? "Updating…" : action.label}
            </Button>
          </Card>
        )}
      </div>
    </div>
  );
}