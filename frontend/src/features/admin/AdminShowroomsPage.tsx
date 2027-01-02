import { useState } from "react";
import { useSnackbar } from "notistack";
import { useAdminShowroomsQuery, useDecideShowroomMutation } from "../../app/api";
import LoadError from "../../components/LoadError";
import { Button, EmptyState, Field, LoadingState, PageHeader } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { googleMapsSearchUrl } from "../../lib/maps";

/** An admin checks that a person really works at the showroom before garages can write to them. */
export default function AdminShowroomsPage() {
  const { data: rows = [], isLoading, isError, refetch } = useAdminShowroomsQuery();
  const [decide, { isLoading: saving }] = useDecideShowroomMutation();
  const [rejecting, setRejecting] = useState<number | null>(null);
  const [reason, setReason] = useState("");
  const { enqueueSnackbar } = useSnackbar();

  if (isLoading) return <LoadingState label="Loading showrooms" />;
  if (isError) return <LoadError onRetry={refetch} />;

  const send = async (id: number, approve: boolean) => {
    try {
      await decide({ id, approve, reason }).unwrap();
      enqueueSnackbar(approve ? "Approved" : "Not approved", { variant: "success" });
      setRejecting(null);
      setReason("");
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not save"), { variant: "error" });
    }
  };
  const waiting = [...rows].sort((a, b) => Number(b.approval_status === "pending") - Number(a.approval_status === "pending"));

  return (
    <div className="space-y-4">
      <PageHeader title="Car showrooms" subtitle="Call the showroom before you approve. Ask if this person works there." />
      {waiting.length === 0 ? (
        <EmptyState title="No showroom has signed up yet" />
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {waiting.map((r) => (
            <li key={r.id} className="ui-card flex flex-col gap-3 p-4">
              <div className="flex flex-wrap justify-between gap-3">
                <div>
                  <p className="m-0 font-semibold">
                    {r.showroom?.name} ({r.showroom?.brand})
                  </p>
                  <p className="m-0 text-sm">{r.showroom?.address || "No address given"}</p>
                  <p className="m-0 mt-1 text-sm text-muted">
                    {r.person}, {[r.email, r.phone].filter(Boolean).join(", ")}
                  </p>
                  <p className="m-0 text-sm text-muted">
                    {r.on_our_map ? "Says they work at a showroom on our map" : "New showroom, not on our map yet"}
                  </p>
                  {r.rejection_reason && <p className="m-0 text-sm">Reason: {r.rejection_reason}</p>}
                </div>
                <p className="m-0 text-sm font-semibold capitalize">{r.approval_status}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {r.showroom?.phone && (
                  <a href={`tel:${r.showroom.phone}`} className="ui-btn ui-btn-secondary text-sm no-underline">
                    Call {r.showroom.phone}
                  </a>
                )}
                {r.showroom && (
                  <a
                    href={googleMapsSearchUrl(Number(r.showroom.latitude), Number(r.showroom.longitude))}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="ui-btn ui-btn-secondary text-sm no-underline"
                  >
                    Open in maps
                  </a>
                )}
                {r.approval_status !== "approved" && (
                  <Button type="button" className="text-sm" disabled={saving} onClick={() => send(r.id, true)}>
                    Approve
                  </Button>
                )}
                {r.approval_status !== "rejected" && rejecting !== r.id && (
                  <Button type="button" variant="secondary" className="text-sm" onClick={() => setRejecting(r.id)}>
                    {r.approval_status === "approved" ? "Stop this login" : "Do not approve"}
                  </Button>
                )}
              </div>
              {rejecting === r.id && (
                <div className="flex flex-wrap items-end gap-2">
                  <Field id={`reason-${r.id}`} label="Reason (they will see it)" value={reason} onChange={(e) => setReason(e.target.value)} />
                  <Button type="button" variant="danger" disabled={saving || !reason.trim()} onClick={() => send(r.id, false)}>
                    Save
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => setRejecting(null)}>
                    Cancel
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
