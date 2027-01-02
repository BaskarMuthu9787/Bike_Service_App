import { useState } from "react";
import { useSnackbar } from "notistack";
import { useAnswerRequestMutation } from "../../app/api";
import { Button, Card, Field, SelectField } from "../../components/ui";
import { apiErrorDetail } from "../../lib/apiError";
import { showDate, today } from "../../lib/carParts";
import { formatRupees } from "../../lib/pricePreview";
import type { ShowroomRequest } from "../../types";
import PartFacts from "./PartFacts";

export default function RequestCard({ request }: { request: ShowroomRequest }) {
  const [send, { isLoading }] = useAnswerRequestMutation();
  const { enqueueSnackbar } = useSnackbar();
  const old = request.answer;
  const [editing, setEditing] = useState(request.status === "waiting");
  const [price, setPrice] = useState(old?.price ?? "");
  const [kind, setKind] = useState<string>(old?.kind ?? "genuine");
  const [ready, setReady] = useState(old?.ready_on ?? "");
  const [note, setNote] = useState(old?.note ?? "");

  const reply = async (body: Record<string, unknown>) => {
    try {
      await send({ id: request.id, ...body }).unwrap();
      enqueueSnackbar("Sent to the garage", { variant: "success" });
      setEditing(false);
    } catch (e) {
      enqueueSnackbar(apiErrorDetail(e, "Could not send"), { variant: "error" });
    }
  };

  return (
    <Card className={`flex flex-col gap-4 p-4 ${request.status === "waiting" && request.can_change ? "!border-2 !border-[var(--color-amber)]" : ""}`}>
      <PartFacts item={request} />

      {!editing && (
        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <p className="m-0 font-semibold">
            {request.status === "closed"
              ? "The garage no longer needs it"
              : request.status === "no_stock"
                ? "You said: not in stock"
                : old
                  ? `You said: ${formatRupees(old.price)} each, ${old.ready_on ? `comes ${showDate(old.ready_on)}` : "in stock"}`
                  : "No answer sent"}
          </p>
          {request.can_change && (
            <Button type="button" variant="secondary" className="text-sm" onClick={() => setEditing(true)}>
              Change answer
            </Button>
          )}
        </div>
      )}

      {editing && request.can_change && (
        <form
          className="grid items-end gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            reply({ price, kind, ready_on: ready || null, note: note.trim() });
          }}
        >
          <Field
            id={`price-${request.id}`}
            label="Price of one, with GST ₹"
            type="number"
            min={1}
            step="0.01"
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
          />
          <SelectField id={`kind-${request.id}`} label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
            <option value="genuine">Genuine</option>
            <option value="other_brand">Other brand</option>
          </SelectField>
          <Field
            id={`ready-${request.id}`}
            label="Comes on (empty = in stock)"
            type="date"
            min={today()}
            value={ready}
            onChange={(e) => setReady(e.target.value)}
          />
          <Field id={`note-${request.id}`} label="Note (optional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <Button type="submit" disabled={isLoading || !(Number(price) > 0)}>
              {isLoading ? "Sending…" : "Send price"}
            </Button>
            <Button type="button" variant="secondary" disabled={isLoading} onClick={() => reply({ no_stock: true })}>
              We do not have it
            </Button>
          </div>
        </form>
      )}
    </Card>
  );
}
