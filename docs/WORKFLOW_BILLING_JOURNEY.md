# Billing & delivery journey (detailed)

End-to-end flow for **final bill → delivery method → payment → return handover** on pickup jobs. Workshop-visit jobs skip the delivery-method step.

Backend **status codes are unchanged**; the app adds UI steps and labels only (virtual **Delivery method** on the job stepper).

## Phase overview

| Phase | UI step | Backend status (typical) | Who acts |
|-------|---------|--------------------------|----------|
| Repairs | Repair approval | `in_service` / `awaiting_repair_approval` | Owner + customer |
| Final bill | 1. Final bill | `in_service` → `waiting_approval` | Owner submits estimate |
| Delivery | 2. Delivery method | still `waiting_approval` / `payment_pending` | Customer saves return preference |
| Payment | 3. Payment | `payment_pending` → `paid` | Customer UPI + owner confirm |
| Handover | 4. Return handover | `paid` → return legs or `closed` | Owner / colleague |

## Step 1 — Final bill

**Owner (before or as sending to customer)**

- Complete approved repair work.
- **Submit estimate** (`POST /bookings/{id}/estimate/`) from `in_service` → `waiting_approval`.
- Or build lines from approved repair list only (empty `items` payload).

**Customer sees**

- **Final bill breakdown**: logistics (inbound pickup already on bill), labour, parts, GST, platform fee, advance, amount due.
- Job stepper: **Bill approval**.

**Owner edit — phase `before_send`**

- Status: `in_service`.
- Edit via estimate form or **`POST /adjust-bill/`** (lines + fees + discount).
- Customer not notified until estimate is submitted.

## Step 2 — Delivery method (pickup only)

**Customer**

- **Return preference** card (above breakdown on billing page).
- Options:
  - Collect at workshop — `drop_fee = 0`
  - Return to original pickup address — road km × ₹/km
  - Return to custom address — map pin + contact
- Must **Save** before final UPI.

**Owner sees**

- **Customer return plan** card (read-only): mode, address summary, return km/fee on bill.
- Can **adjust-bill** to override `drop_fee` / `pickup_fee` if needed.

**System**

- `POST /return-preference/` recalculates `total_amount`.
- `assert_final_payment_ready` blocks final UPI without `drop_mode`.
- Job stepper highlights **Delivery method** until saved.

## Step 3 — Payment

**Customer**

- **Final bill breakdown** shows locked return type and return journey fee.
- Pays **amount due** (UPI).
- Stepper: **Payment pending**.

**Owner**

- Confirms UPI when customer reports paid.
- **Edit phase `after_send`**: still allowed until payment captured (`waiting_approval`, `payment_pending`).

**Owner edit — phase `after_send`**

- **`POST /adjust-bill/`** — same fields as before send.
- Customer receives **Bill updated** notification (in-app).

**Locked**

- After `paid`: adjust-bill returns error; breakdown is read-only for amounts.

## Step 4 — Return handover (pickup)

| Pre-paid `drop_mode` | Owner action |
|----------------------|--------------|
| `workshop_pickup` | **Mark closed** when customer collects |
| `return_to_pickup` / `return_to_custom` | **Start return delivery** → colleague or self-run → handover → **closed** |

**Post-payment return plan** card + notification repeat the locked choice.

## Owner edit matrix

| When | Status | API | Customer notified |
|------|--------|-----|-------------------|
| Before estimate sent | `in_service` | `estimate`, `adjust-bill` | No (until estimate sent) |
| After estimate sent, before pay | `waiting_approval`, `payment_pending` | `adjust-bill` | Yes on adjust |
| After pay | `paid`+ | — | N/A (locked) |

## UI surfaces

| Surface | Contents |
|---------|----------|
| `/bookings/:id` | Job stepper (+ delivery step), billing journey banner, breakdown, return preference, owner editor |
| `/bookings/:id/billing` | Same billing-focused layout |
| `docs/Chennai_BikeCare_Application_Workflow.html` | §5.4 visuals |

## Related

- [BILLING_ESTIMATE_PAYMENTS.md](BILLING_ESTIMATE_PAYMENTS.md)
- [RETURN_DELIVERY_WORKFLOW.md](RETURN_DELIVERY_WORKFLOW.md)
- [WORK_REPAIR_APPROVAL.md](WORK_REPAIR_APPROVAL.md)