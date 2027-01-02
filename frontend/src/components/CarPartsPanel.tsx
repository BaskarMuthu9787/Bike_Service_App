import { useState } from "react";
import { useSnackbar } from "notistack";
import {
  useAddCarPartPhotoMutation,
  useCarPartsQuery,
  useChangeCarPartMutation,
  useConfirmLegPayoutMutation,
  useGetWorkshopTeamQuery,
  useMoveCarPartMutation,
  useShowroomsQuery,
} from "../app/api";
import { googleMapsSearchUrl } from "../lib/maps";
import { COLLECT_TEXT, chosenQuote, partApproved, partStatusText, showDate, today } from "../lib/carParts";
import { formatRupees } from "../lib/pricePreview";
import type { Booking, CollectBy, GaragePart } from "../types";
import { AddPhoto, PrivatePhoto, carPartPhotoPath } from "./Photos";
import { Button, Card, Field, SelectField } from "./ui";

type Change = (args: { path?: string; method?: "POST" | "DELETE"; body?: Record<string, unknown> }, done?: string) => Promise<boolean>;

/** For the garage: ask showrooms by phone, write down what they say, then order and receive. */
export default function CarPartsPanel({ booking }: { booking: Booking }) {
  const isCar = booking.vertical === "car";
  const { data } = useCarPartsQuery(booking.id, { skip: !isCar });
  const [send, { isLoading: saving }] = useChangeCarPartMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [vin, setVin] = useState("");
  if (!isCar || !data) return null;

  const car = booking.car_detail;
  const open =
    ["in_service", "awaiting_repair_approval"].includes(booking.status) && !booking.cancellation_return_pending;
  if (!open && data.parts.length === 0) return null;
  const cancelled = booking.status === "cancelled" || Boolean(booking.cancellation_return_pending);

  const change: Change = async (args, done) => {
    try {
      await send({ id: booking.id, ...args }).unwrap();
      if (done) enqueueSnackbar(done, { variant: "success" });
      return true;
    } catch (e) {
      const sent = (e as { data?: Record<string, unknown> | unknown[] })?.data;
      const first = Array.isArray(sent) ? sent[0] : sent && Object.values(sent).flat()[0];
      enqueueSnackbar(typeof first === "string" ? first : "Could not save", { variant: "error" });
      return false;
    }
  };

  return (
    <Card className="p-4 flex flex-col gap-4">
      <div>
        <h3 className="m-0 font-semibold">Parts from the showroom</h3>
        <p className="m-0 mt-1 text-sm text-muted">
          Call the showrooms, write down each price, and choose one. Then put the part in the repair list for the
          customer.
        </p>
      </div>

      {car && (
        <div className="rounded-lg bg-[var(--color-surface-muted)] p-3 text-sm">
          <p className="m-0">
            Tell the showroom:{" "}
            <strong>
              {car.brand} {car.model} {car.variant ?? ""} {car.year}
              {car.fuel_type ? `, ${car.fuel_type}` : ""}
            </strong>
          </p>
          {data.vin ? (
            <p className="m-0 mt-1">
              Chassis number: <strong className="font-mono">{data.vin}</strong>
            </p>
          ) : (
            open && (
              <form
                className="mt-2 flex flex-wrap items-end gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  await change({ path: "vin/", body: { vin } }, "Chassis number saved");
                }}
              >
                <Field
                  id="part-vin"
                  label="Chassis number (on the RC, 17 letters and digits)"
                  value={vin}
                  onChange={(e) => setVin(e.target.value)}
                />
                <Button type="submit" variant="secondary" disabled={saving || !vin.trim()}>
                  Save
                </Button>
              </form>
            )
          )}
        </div>
      )}

      {data.parts.length > 0 && (
        <ul className="m-0 list-none flex flex-col gap-3 p-0">
          {data.parts.map((part) => (
            <PartRow key={part.id} booking={booking} part={part} open={open} cancelled={cancelled} repairing={booking.status === "in_service"} saving={saving} change={change} />
          ))}
        </ul>
      )}

      <RunPay booking={booking} />

      {open && (
        <form
          className="grid items-end gap-3 border-t border-[var(--color-border)] pt-4 sm:grid-cols-[2fr_1.3fr_0.7fr_auto]"
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await change(
              { body: { name: name.trim(), part_number: number.trim(), quantity: Number(quantity) || 1 } },
              "Part added. Now add the showroom prices.",
            );
            if (ok) {
              setName("");
              setNumber("");
              setQuantity("1");
            }
          }}
        >
          <Field id="part-name" label="Part needed" placeholder="Front shock absorber" value={name} onChange={(e) => setName(e.target.value)} />
          <Field id="part-number" label="Part number (if known)" value={number} onChange={(e) => setNumber(e.target.value)} />
          <Field id="part-qty" label="Quantity" type="number" min={1} max={50} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          <Button type="submit" disabled={saving || !name.trim()}>
            Add part
          </Button>
        </form>
      )}
    </Card>
  );
}

function PartRow({
  booking,
  part,
  open,
  cancelled,
  repairing,
  saving,
  change,
}: {
  booking: Booking;
  part: GaragePart;
  open: boolean;
  /** The customer cancelled. An ordered part they pay for still has to come. */
  cancelled: boolean;
  repairing: boolean;
  saving: boolean;
  change: Change;
}) {
  const asking = part.status === "asking";
  const chosen = chosenQuote(part);
  const approved = partApproved(part);
  const [adding, setAdding] = useState(part.quotes.length === 0);
  const [date, setDate] = useState(part.expected_on ?? "");
  const [bill, setBill] = useState("");
  const orderDate = date || (chosen?.ready_on && chosen.ready_on >= today() ? chosen.ready_on : "");

  const state = !asking
    ? partStatusText(part)
    : approved
      ? "Customer approved. You can order it."
      : part.decision === "approved"
        ? "You changed the price or who brings it. Send the repair list again."
        : part.decision === "pending"
          ? "Waiting for the customer's answer"
          : part.decision === "deferred"
            ? "Customer said do it later"
            : chosen
              ? "Ready for the repair list"
              : "Add a showroom price";

  return (
    <li className="rounded-lg border border-[var(--color-border)] p-3 flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="m-0 font-semibold">
            {part.name}
            {part.quantity > 1 ? ` × ${part.quantity}` : ""}
          </p>
          {part.part_number && <p className="m-0 text-xs text-muted">No. {part.part_number}</p>}
          <p className="m-0 mt-1 text-sm text-[var(--color-leaf)] font-medium">{state}</p>
        </div>
        {open && asking && (!part.decision || part.decision === "deferred") && (
          <Button type="button" variant="ghost" className="text-xs" disabled={saving} onClick={() => change({ path: `${part.id}/`, method: "DELETE" })}>
            Remove
          </Button>
        )}
      </div>

      <PartPhotos booking={booking} part={part} open={open} />

      {open && asking && <AskShowrooms booking={booking} part={part} saving={saving} change={change} />}

      {part.quotes.length > 0 && (
        <ul className="m-0 list-none flex flex-col gap-1.5 p-0" aria-label={`Showroom prices for ${part.name}`}>
          {part.quotes.map((q) => (
            <li key={q.id}>
              <label className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-sm">
                <input
                  type="radio"
                  name={`quote-${part.id}`}
                  checked={q.id === part.chosen_quote}
                  disabled={!open || !asking || saving}
                  onChange={() => change({ path: `${part.id}/choose/`, body: { quote: q.id } })}
                />
                <strong className="tabular-nums">{formatRupees(q.price)}</strong>
                <span>{q.showroom}</span>
                <span className="text-muted">{q.kind_label}</span>
                <span className="text-muted">{q.ready_on ? `comes ${showDate(q.ready_on)}` : "in stock"}</span>
                {q.phone && (
                  <a href={`tel:${q.phone}`} className="font-semibold text-[var(--color-leaf)]">
                    Call
                  </a>
                )}
                {q.note && <span className="text-muted">{q.note}</span>}
              </label>
            </li>
          ))}
        </ul>
      )}

      {open && asking && chosen && (
        <SelectField
          id={`collect-${part.id}`}
          label="Who brings the part?"
          value={part.collect_by}
          disabled={saving}
          onChange={(e) => change({ path: `${part.id}/collect-by/`, body: { collect_by: e.target.value } })}
        >
          {(Object.keys(COLLECT_TEXT) as CollectBy[]).map((who) => (
            <option key={who} value={who}>
              {COLLECT_TEXT[who]}
            </option>
          ))}
        </SelectField>
      )}

      {open && asking && (adding ? (
        <QuoteForm bookingId={booking.id} part={part} saving={saving} change={change} onSaved={() => setAdding(false)} />
      ) : (
        <Button type="button" variant="secondary" className="self-start text-sm" onClick={() => setAdding(true)}>
          Add another showroom price
        </Button>
      ))}

      {open && repairing && asking && approved && (
        <div className="flex flex-wrap items-end gap-2">
          <Field id={`order-date-${part.id}`} label="Will come on" type="date" min={today()} value={orderDate} onChange={(e) => setDate(e.target.value)} />
          <Button
            type="button"
            disabled={saving}
            onClick={() => change({ path: `${part.id}/order/`, body: { expected_on: orderDate || null } }, "Marked as ordered. The customer was told.")}
          >
            I ordered this part
          </Button>
        </div>
      )}

      {open && part.status === "ordered" && part.collect_by === "garage" && (
        <WhoGoes booking={booking} part={part} saving={saving} change={change} />
      )}

      {cancelled && (part.status === "ordered" || part.status === "collected") && (
        <p className="m-0 text-sm">The customer cancelled but pays for this part. Collect it and give it to them.</p>
      )}
      {((open && repairing && (part.status === "ordered" || part.status === "collected" || (asking && approved))) ||
        (cancelled && (part.status === "ordered" || part.status === "collected"))) && (
        <div className="flex flex-wrap items-end gap-2">
          <Field id={`bill-${part.id}`} label="Showroom bill number (optional)" value={bill} onChange={(e) => setBill(e.target.value)} />
          <Button
            type="button"
            variant={asking ? "secondary" : "primary"}
            disabled={saving}
            onClick={() => change({ path: `${part.id}/arrived/`, body: { bill_number: bill.trim() } }, "Marked as arrived. The customer was told.")}
          >
            Part is here
          </Button>
        </div>
      )}

      {open && (part.status === "ordered" || part.status === "collected") && (
        <div className="flex flex-wrap items-end gap-2">
          <Field id={`new-date-${part.id}`} label="Delayed? New date" type="date" min={today()} value={date} onChange={(e) => setDate(e.target.value)} />
          <Button
            type="button"
            variant="secondary"
            disabled={saving || !date || date === part.expected_on}
            onClick={() => change({ path: `${part.id}/date/`, body: { expected_on: date } }, "New date saved. The customer was told.")}
          >
            Save new date
          </Button>
        </div>
      )}
    </li>
  );
}

function QuoteForm({ bookingId, part, saving, change, onSaved }: { bookingId: number; part: GaragePart; saving: boolean; change: Change; onSaved: () => void }) {
  const { data: near } = useShowroomsQuery(bookingId);
  const [placeId, setPlaceId] = useState("");
  const place = near?.showrooms.find((s) => String(s.id) === placeId);
  const [showroom, setShowroom] = useState("");
  const [phone, setPhone] = useState("");
  const [price, setPrice] = useState("");
  const [kind, setKind] = useState("genuine");
  const [ready, setReady] = useState("");

  return (
    <form
      className="grid items-end gap-3 rounded-lg bg-[var(--color-surface-muted)] p-3 sm:grid-cols-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const ok = await change({
          path: `${part.id}/quotes/`,
          body: { place: place?.id ?? null, showroom: showroom.trim(), phone: phone.trim(), price, kind, ready_on: ready || null },
        });
        if (ok) onSaved();
      }}
    >
      {(near?.showrooms.length ?? 0) > 0 && (
        <SelectField
          id={`place-${part.id}`}
          label={`${near!.brand} showroom near you`}
          value={placeId}
          onChange={(e) => {
            const next = near!.showrooms.find((s) => String(s.id) === e.target.value);
            setPlaceId(e.target.value);
            setShowroom(next?.name ?? "");
            setPhone(next?.phone ?? "");
          }}
        >
          <option value="">Another showroom</option>
          {near!.showrooms.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}, {s.km} km
            </option>
          ))}
        </SelectField>
      )}
      <Field id={`showroom-${part.id}`} label="Showroom" placeholder="ABC Hyundai, Guindy" value={showroom} onChange={(e) => setShowroom(e.target.value)} />
      <Field id={`phone-${part.id}`} label="Phone" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} />
      <Field id={`price-${part.id}`} label="Price of one, with GST ₹" type="number" min={1} step="0.01" value={price} onChange={(e) => setPrice(e.target.value)} />
      <SelectField id={`kind-${part.id}`} label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="genuine">Genuine</option>
        <option value="other_brand">Other brand</option>
      </SelectField>
      <Field id={`ready-${part.id}`} label="Comes on (empty = in stock)" type="date" min={today()} value={ready} onChange={(e) => setReady(e.target.value)} />
      <Button type="submit" disabled={saving || !showroom.trim() || !(Number(price) > 0)}>
        Save price
      </Button>
    </form>
  );
}

/** The old part, so the showroom knows what is needed, and later the showroom's bill. */
function PartPhotos({ booking, part, open }: { booking: Booking; part: GaragePart; open: boolean }) {
  const [add, { isLoading }] = useAddCarPartPhotoMutation();
  const bill = part.status !== "asking" && part.status !== "cancelled";
  const send = (kind: "photo" | "bill-photo") => (photo: File) => add({ id: booking.id, partId: part.id, kind, photo }).unwrap();
  if (!open && !part.has_photo && !part.has_bill_photo) return null;
  return (
    <div className="flex flex-wrap items-start gap-3">
      {part.has_photo && <PrivatePhoto path={carPartPhotoPath(booking.id, part.id, "photo")} alt={`Photo of ${part.name}`} />}
      {part.has_bill_photo && (
        <PrivatePhoto path={carPartPhotoPath(booking.id, part.id, "bill-photo")} alt={`Showroom bill for ${part.name}`} />
      )}
      {open && (
        <div className="flex flex-wrap gap-2">
          {part.status === "asking" && (
            <AddPhoto label={part.has_photo ? "Change photo" : "Add photo of the old part"} busy={isLoading} onPick={send("photo")} />
          )}
          {bill && (
            <AddPhoto label={part.has_bill_photo ? "Change bill photo" : "Add photo of the showroom bill"} busy={isLoading} onPick={send("bill-photo")} />
          )}
        </div>
      )}
    </div>
  );
}

/** Showrooms with a login get the request in the app. The others are still phoned. */
function AskShowrooms({ booking, part, saving, change }: { booking: Booking; part: GaragePart; saving: boolean; change: Change }) {
  const { data: near } = useShowroomsQuery(booking.id);
  const asked = new Set(part.asks.map((a) => a.showroom));
  const free = (near?.showrooms ?? []).filter((s) => s.has_login && !asked.has(s.id));
  if (free.length === 0 && part.asks.length === 0) return null;
  return (
    <div className="flex flex-col gap-2 text-sm">
      {part.asks.map((a) => (
        <span key={a.showroom}>
          {a.name}: <strong className="font-medium">{a.status_label}</strong>
        </span>
      ))}
      {free.length > 0 && (
        <Button
          type="button"
          className="self-start text-sm"
          disabled={saving}
          onClick={() =>
            change({ path: `${part.id}/ask/`, body: { showrooms: free.map((s) => s.id) } }, "Request sent. You get an alert when they reply.")
          }
        >
          {free.length === 1 ? `Ask ${free[0].name} in the app` : `Ask ${free.length} showrooms in the app`}
        </Button>
      )}
    </div>
  );
}

/** An ordered part that the garage fetches: the owner goes, or sends a colleague. */
function WhoGoes({ booking, part, saving, change }: { booking: Booking; part: GaragePart; saving: boolean; change: Change }) {
  const { data: team = [] } = useGetWorkshopTeamQuery();
  const [move, { isLoading: moving }] = useMoveCarPartMutation();
  const { enqueueSnackbar } = useSnackbar();
  const [member, setMember] = useState("");
  const free = team.filter((m) => m.is_active && m.available_for_runs !== false);
  const sent = part.run_status === "pending" || part.run_status === "active";

  return (
    <div className="flex flex-col gap-2 rounded-lg bg-[var(--color-surface-muted)] p-3">
      {sent && (
        <p className="m-0 text-sm font-medium">
          {part.run_name} {part.run_status === "active" ? "is collecting it" : "was asked to collect it"}.
        </p>
      )}
      <div className="flex flex-wrap items-end gap-2">
        {free.length > 0 && (
          <>
            <SelectField id={`member-${part.id}`} label="Send a colleague" value={member} onChange={(e) => setMember(e.target.value)}>
              <option value="">Choose</option>
              {free.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.display_name}
                </option>
              ))}
            </SelectField>
            <Button
              type="button"
              variant="secondary"
              disabled={saving || !member}
              onClick={() => change({ path: `${part.id}/colleague/`, body: { member: Number(member) } }, "Your colleague was asked")}
            >
              Send
            </Button>
          </>
        )}
        <Button
          type="button"
          variant="secondary"
          disabled={moving}
          onClick={async () => {
            try {
              await move({ id: booking.id, partId: part.id, step: "collected" }).unwrap();
            } catch {
              enqueueSnackbar("Could not save", { variant: "error" });
            }
          }}
        >
          I collected it myself
        </Button>
      </div>
    </div>
  );
}

/** What the garage owes its colleagues for finished showroom trips. */
function RunPay({ booking }: { booking: Booking }) {
  const [pay, { isLoading }] = useConfirmLegPayoutMutation();
  const { enqueueSnackbar } = useSnackbar();
  const done = (booking.leg_assignments ?? []).filter((a) => a.leg === "parts_collect" && a.status === "completed");
  if (done.length === 0) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-2 p-0 text-sm">
      {done.map((a) => (
        <li key={a.id} className="flex flex-wrap items-center justify-between gap-2">
          <span>
            {a.assigned_user_name} collected parts: ₹{a.payout_amount}
          </span>
          {a.payout_paid_at ? (
            <span className="font-semibold text-[var(--color-leaf)]">Paid</span>
          ) : (
            <Button
              type="button"
              variant="secondary"
              className="text-sm"
              disabled={isLoading}
              onClick={async () => {
                try {
                  await pay({ id: booking.id, assignment_id: a.id }).unwrap();
                  enqueueSnackbar("Marked as paid", { variant: "success" });
                } catch {
                  enqueueSnackbar("Could not save", { variant: "error" });
                }
              }}
            >
              Mark paid to colleague
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** For everybody on the booking: which parts are coming, and when. */
export function CarPartsStatus({ booking, isCustomer = false }: { booking: Booking; isCustomer?: boolean }) {
  const [move, { isLoading }] = useMoveCarPartMutation();
  const { enqueueSnackbar } = useSnackbar();
  const parts = (booking.car_parts ?? []).filter(
    (p) =>
      p.status !== "cancelled" &&
      booking.repair_options?.some((o) => o.id === p.repair_option && o.customer_decision === "approved"),
  );
  const cancelled = booking.status === "cancelled" || Boolean(booking.cancellation_return_pending);
  if (cancelled) {
    const bought = Number(booking.total_amount) > 0 ? parts.filter((p) => p.status !== "asking" && p.collect_by !== "customer") : [];
    if (!isCustomer || bought.length === 0) return null;
    return (
      <Card className="p-4">
        <p className="m-0 font-semibold">Parts you pay for</p>
        <ul className="m-0 mt-2 list-none flex flex-col gap-1 p-0 text-sm">
          {bought.map((p) => (
            <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
              <span>
                {p.name}
                {p.quantity > 1 ? ` × ${p.quantity}` : ""}
              </span>
              <span className="font-medium">{partStatusText(p)}</span>
            </li>
          ))}
        </ul>
        <p className="m-0 mt-2 text-sm">These parts are yours. Ask the garage to give them to you.</p>
      </Card>
    );
  }
  if (parts.length === 0 || !["in_service", "repair_finished"].includes(booking.status)) return null;
  const waiting = parts.some((p) => p.status === "ordered" || p.status === "collected");
  return (
    <Card className={`p-4 ${waiting ? "!border-[var(--color-amber)]" : ""}`}>
      <p className="m-0 font-semibold">{waiting ? "Waiting for parts" : "Parts for your car"}</p>
      <ul className="m-0 mt-2 list-none flex flex-col gap-1 p-0 text-sm">
        {parts.map((p) => (
          <li key={p.id} className="flex flex-wrap justify-between gap-x-3">
            <span>
              {p.name}
              {p.quantity > 1 ? ` × ${p.quantity}` : ""} <span className="text-muted">({p.kind_label})</span>
            </span>
            <span className="font-medium">{partStatusText(p)}</span>
            {(p.has_photo || p.has_bill_photo) && (
              <div className="mt-1 flex w-full flex-wrap gap-3">
                {p.has_photo && <PrivatePhoto path={carPartPhotoPath(booking.id, p.id, "photo")} alt={`Photo of ${p.name}`} />}
                {p.has_bill_photo && (
                  <PrivatePhoto path={carPartPhotoPath(booking.id, p.id, "bill-photo")} alt={`Showroom bill for ${p.name}`} />
                )}
              </div>
            )}
            {isCustomer && p.collect_by === "customer" && p.status === "ordered" && (
              <div className="mt-1 flex w-full flex-col gap-2 rounded-lg bg-[var(--color-surface-muted)] p-3">
                <span>
                  You collect it from <strong>{p.showroom}</strong>
                  {p.place?.address ? `, ${p.place.address}` : ""} and pay{" "}
                  <strong>{formatRupees(Number(p.price) * p.quantity)}</strong> there.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {p.phone && (
                    <a href={`tel:${p.phone}`} className="ui-btn ui-btn-secondary text-sm no-underline">
                      Call
                    </a>
                  )}
                  {p.place && (
                    <a
                      href={googleMapsSearchUrl(p.place.lat, p.place.lng)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ui-btn ui-btn-secondary text-sm no-underline"
                    >
                      Open in maps
                    </a>
                  )}
                  <Button
                    type="button"
                    className="text-sm"
                    disabled={isLoading}
                    onClick={async () => {
                      try {
                        await move({ id: booking.id, partId: p.id, step: "collected" }).unwrap();
                        enqueueSnackbar("Thanks. The garage was told.", { variant: "success" });
                      } catch {
                        enqueueSnackbar("Could not save", { variant: "error" });
                      }
                    }}
                  >
                    I have the part
                  </Button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </Card>
  );
}
