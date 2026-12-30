import { useState } from "react";
import { useSnackbar } from "notistack";
import {
  useCreateWorkshopMemberMutation,
  useGetWorkshopContextQuery,
  useGetWorkshopTeamQuery,
  useUpdateWorkshopMemberMutation,
} from "../../app/api";
import { useAppSelector } from "../../hooks/redux";
import { Button, Card, EmptyState, Field, LoadingState, PageHeader } from "../../components/ui";

export default function MechanicTeamPage() {
  const user = useAppSelector((s) => s.auth.user);
  const { data: ctx, isLoading: ctxLoading } = useGetWorkshopContextQuery(undefined, {
    skip: user?.role !== "mechanic",
  });
  const { data: team = [], isLoading } = useGetWorkshopTeamQuery(undefined, {
    skip: user?.role !== "mechanic" || ctx?.workshop_role === "colleague",
  });
  const [createMember, { isLoading: creating }] = useCreateWorkshopMemberMutation();
  const [updateMember] = useUpdateWorkshopMemberMutation();
  const { enqueueSnackbar } = useSnackbar();

  const [displayName, setDisplayName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  if (user?.role !== "mechanic") {
    return <EmptyState title="Mechanics only" />;
  }
  if (ctxLoading) return <LoadingState label="Loading workshop" />;
  if (ctx?.workshop_role === "colleague") {
    return (
      <EmptyState
        title="Workshop colleague"
        description={`You run pickup and return jobs for ${ctx.owner_name || "your workshop"}. Open My runs from the mechanic dashboard.`}
      />
    );
  }

  const addMember = async () => {
    if (!displayName.trim() || !phone.trim()) {
      enqueueSnackbar("Name and phone required", { variant: "warning" });
      return;
    }
    if (password.length < 8) {
      enqueueSnackbar("Set a first password of at least 8 characters", { variant: "warning" });
      return;
    }
    try {
      await createMember({
        display_name: displayName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        password,
      }).unwrap();
      enqueueSnackbar("Colleague added", { variant: "success" });
      setDisplayName("");
      setPhone("");
      setEmail("");
      setPassword("");
    } catch (e: unknown) {
      const detail = (e as { data?: { detail?: string } })?.data?.detail;
      enqueueSnackbar(detail || "Could not add colleague", { variant: "error" });
    }
  };

  return (
    <div className="max-w-2xl space-y-4 animate-fade-up">
      <PageHeader
        title="Workshop team"
        subtitle="Add colleagues for pickup and return runs (pickup service bookings only)."
      />

      <Card className="p-4 space-y-3">
        <h3 className="font-semibold text-sm">Add colleague</h3>
        <Field label="Display name" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        <Field label="Phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        <Field
          label="Email (login)"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="colleague@example.com"
        />
        <Field
          label="First password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="At least 8 characters"
        />
        <p className="text-xs text-muted m-0">
          Give this password only to your colleague. They sign in with their phone or email.
        </p>
        <Button type="button" disabled={creating} onClick={addMember}>
          {creating ? "Adding…" : "Add colleague"}
        </Button>
      </Card>

      <Card className="p-4 space-y-3">
        <h3 className="font-semibold text-sm">Team members</h3>
        {isLoading ? (
          <LoadingState label="Loading team" />
        ) : team.length === 0 ? (
          <p className="text-sm text-muted m-0">No colleagues yet.</p>
        ) : (
          <ul className="space-y-2 m-0 p-0 list-none">
            {team.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--color-border)] p-3"
              >
                <div>
                  <p className="font-medium text-sm m-0">{m.display_name}</p>
                  <p className="text-xs text-muted m-0">
                    {m.phone}
                    {m.email ? ` · ${m.email}` : ""}
                    {m.is_active && m.available_for_runs === false ? " · off today" : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {m.is_active && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="text-xs"
                      onClick={async () => {
                        try {
                          await updateMember({
                            id: m.id,
                            available_for_runs: !m.available_for_runs,
                          }).unwrap();
                          enqueueSnackbar(
                            m.available_for_runs ? "Marked unavailable for runs" : "Available for runs",
                            { variant: "success" },
                          );
                        } catch {
                          enqueueSnackbar("Update failed", { variant: "error" });
                        }
                      }}
                    >
                      {m.available_for_runs ? "Off today" : "Available"}
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="secondary"
                    className="text-xs"
                    onClick={async () => {
                      try {
                        await updateMember({ id: m.id, is_active: !m.is_active }).unwrap();
                        enqueueSnackbar(m.is_active ? "Deactivated" : "Activated", { variant: "success" });
                      } catch {
                        enqueueSnackbar("Update failed", { variant: "error" });
                      }
                    }}
                  >
                    {m.is_active ? "Deactivate" : "Activate"}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}