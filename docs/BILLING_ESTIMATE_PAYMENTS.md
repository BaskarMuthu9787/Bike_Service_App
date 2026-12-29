# Billing, estimate, and payments

## Bill summary (every booking detail)

- **Total** — labour + parts + pickup/drop fees + GST + platform fee − discount
- **Due** — `total_amount − advance_paid`
- **Advance paid** — confirmed UPI/Razorpay

Recalculated on: accept (pickup fee), estimate submit, return preference (drop fee), owner bill adjust, payment confirm.

## Final bill breakdown (UI)

On booking detail and `/bookings/:id/billing`, the **Final bill breakdown** card lists:

| Section | Contents |
|---------|----------|
| **Logistics** | Pickup fee (workshop → customer), return delivery fee (with km when applicable) |
| **Labour** | Estimate lines from approved repair work |
| **Parts** | Spare line items |
| **Repair approval reference** | Deferred jobs (not billed) and approved jobs for clarity |
| **Totals** | Subtotal, GST %, platform fee %, discount, advance, **amount due** |

Return type is **highlighted** in the breakdown: customer must lock **workshop pickup** vs **doorstep return** before paying.

## Return delivery — before payment (pickup jobs)

Customer chooses on **Return preference** (same pages as billing):

1. **Collect from workshop** — drop fee ₹0  
2. **Return to original pickup address** — drop km × rate  
3. **Return to another address** — map pin + contact  

- **Frontend** blocks final UPI until `drop_mode` is saved.  
- **Backend** rejects final UPI/Razorpay orders without `drop_mode` on pickup bookings (`assert_final_payment_ready`).

After **final payment is confirmed**:

| Return choice | Mechanic next step |
|---------------|-------------------|
| Workshop pickup | **Mark closed** when customer collects at workshop |
| Doorstep return | **Start return delivery** → return leg statuses → handover → closed |

Pickup bookings **no longer auto-close** on payment — the mechanic follows the pre-paid return plan. Workshop-visit jobs may still auto-close after pay.

Mechanic receives a notification with the return type when final payment is confirmed.

## Repair approval (required before final estimate)

See [WORK_REPAIR_APPROVAL.md](WORK_REPAIR_APPROVAL.md). Status **`awaiting_repair_approval`** sits between **`in_service`** and **`waiting_approval`**.

- Mechanic **Send list** → customer **notification** → customer approves on `/bookings/:id/work-approval`.
- Backend **blocks** final estimate until at least one repair is **approved**.
- Approved lines are copied into the estimate when the owner submits the bill.

## Final estimate (bill)

| Who | Action |
|-----|--------|
| Owner | After approved repairs are done — **Submit estimate** (`POST /bookings/{id}/estimate/`) |
| From `in_service` | → `waiting_approval` (can auto-build lines from customer-**approved** repair options) |
| Owner adjust | **`POST /bookings/{id}/adjust-bill/`** — edit line items, pickup_fee, drop_fee, discount while `in_service` / `waiting_approval` / `payment_pending` |
| Customer | Pay via billing / UPI after return type + breakdown review |

### adjust-bill API

```json
{
  "items": [{ "item_type": "labour|part|other", "description": "...", "quantity": 1, "unit_price": "499.00" }],
  "pickup_fee": "120.00",
  "drop_fee": "80.00",
  "discount_amount": "0"
}
```

All fields optional except at least one must be sent. Totals recalculate server-side.

## UPI flow

1. Customer **Pay** (advance at `requested`, final after estimate + **return option** on pickup)
2. Pay mechanic VPA via GPay / PhonePe / Paytm → **I have paid**
3. Owner **Confirm UPI received** on booking or `/bookings/:id/billing`
4. Advance: updates `advance_paid` only
5. Final: → `paid` (then return plan per `drop_mode`)

**Owner must confirm** — money is not auto-captured without confirm.

## Status labels vs one bill

| Stepper | Status | Customer focus |
|---------|--------|----------------|
| Bill approval | `waiting_approval` | Review breakdown + return type |
| Payment pending | `payment_pending` | Same bill; pay **amount due** |

There is a single bill object in the API — not separate amounts per stepper chip.

## Dedicated billing UI

`/bookings/:id/billing` — billing journey banner, return preference (pickup), final breakdown, owner editor, customer return plan (owner), payment panels, submit estimate.

## Job stepper: Delivery method (virtual step)

On pickup bookings, the job stepper inserts **Delivery method** between **Bill approval** and **Payment pending**. This is a **UI-only** step (no new database status).

## Owner edit rules

| Phase | Status | Can edit bill? |
|-------|--------|----------------|
| Before send | `in_service` | Yes — estimate or `adjust-bill` |
| After send, before pay | `waiting_approval`, `payment_pending` | Yes — `adjust-bill` (customer notified) |
| After pay | `paid` and later | No |

Full walkthrough: [WORKFLOW_BILLING_JOURNEY.md](WORKFLOW_BILLING_JOURNEY.md)

## Related

- [LOGISTICS_WORKFLOW.md](LOGISTICS_WORKFLOW.md) — fee calculation
- [RETURN_DELIVERY_WORKFLOW.md](RETURN_DELIVERY_WORKFLOW.md) — after `paid`
- [WORK_REPAIR_APPROVAL.md](WORK_REPAIR_APPROVAL.md) — before estimate