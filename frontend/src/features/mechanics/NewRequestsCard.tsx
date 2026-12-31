import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSnackbar } from "notistack";
import { useAcceptBookingMutation, useNearbyRequestsQuery } from "../../app/api";
import { Button, ButtonLink, Card } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";

const SHOWN = 3;

/** Requests waiting for an answer, on the first screen the mechanic sees. */
export default function NewRequestsCard() {
  const { data: requests = [] } = useNearbyRequestsQuery(undefined, { pollingInterval: 15000 });
  const [accept, { isLoading: accepting }] = useAcceptBookingMutation();
  const [confirmId, setConfirmId] = useState<number | null>(null);
  const { enqueueSnackbar } = useSnackbar();
  const navigate = useNavigate();

  if (requests.length === 0) return null;

  const acceptJob = async (id: number) => {
    try {
      await accept(id).unwrap();
      enqueueSnackbar("Job accepted", { variant: "success" });
      navigate(`/bookings/${id}`);
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Accept failed"), { variant: "error" });
      setConfirmId(null);
    }
  };

  return (
    <Card className="space-y-3 !border-2 !border-[var(--color-amber)] p-4 md:p-5">
      <h2 className="m-0 text-xl font-bold">
        {requests.length} new request{requests.length === 1 ? "" : "s"} waiting
      </h2>
      <ul className="space-y-3 m-0 p-0 list-none">
        {requests.slice(0, SHOWN).map((b) => (
          <li
            key={b.id}
            className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--color-border)] pt-3"
          >
            <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
              <p className="m-0 text-lg font-bold leading-tight first-letter:uppercase">
                {b.service_type.replace(/_/g, " ")}
                {b.distance_km != null ? `, ${b.distance_km} km away` : ""}
              </p>
              <p className="text-sm opacity-75 m-0 line-clamp-2">{b.issue_description}</p>
              <p className="text-xs text-muted m-0">
                {b.booking_number}
                {b.request_expires_at
                  ? `, answer by ${new Date(b.request_expires_at).toLocaleTimeString("en-IN", {
                      hour: "numeric",
                      minute: "2-digit",
                    })}`
                  : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {confirmId === b.id ? (
                <>
                  <Button type="button" disabled={accepting} onClick={() => acceptJob(b.id)}>
                    {accepting ? "Accepting…" : "Confirm accept"}
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setConfirmId(null)}>
                    Not now
                  </Button>
                </>
              ) : (
                <>
                  <Button type="button" onClick={() => setConfirmId(b.id)}>
                    Accept job
                  </Button>
                  <ButtonLink to={`/bookings/${b.id}`} variant="secondary">
                    Details
                  </ButtonLink>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {requests.length > SHOWN && (
        <ButtonLink to="/mechanic/requests" variant="secondary">
          See all {requests.length}
        </ButtonLink>
      )}
    </Card>
  );
}
