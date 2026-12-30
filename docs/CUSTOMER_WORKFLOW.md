# Customer workflow

## Journey overview

1. **Choose vertical** — Bike (`/bike`) or Car (`/car`) after login.
2. **Add vehicle** — Bikes or cars under My garage.
3. **Book service** — Wizard: vehicle → issue → location → nearby mechanic → submit.
4. **Optional advance** — At status `requested`, pay ~30% UPI advance on booking **Actions**.
5. **Track job** — `/bookings/:id`: stepper, map, chat, notifications (bell).
6. **Pickup mode extras** — Workshop runner card, Google Maps trip when mechanic/colleague shares route.
7. **Repair approval** — At `in_service`, mechanic sends inspection list → you get a **notification** → `/bookings/:id/work-approval` — choose **Do now** / **Do later** per job.
8. **After final estimate** — Return preference (pickup only) → final UPI pay.
8. **Review** — After `paid` / `closed`.

## Pickup service — what customer sees by status

| Status phase | Customer UI |
|--------------|-------------|
| `requested` | Advance pay; wait for accept |
| `accepted` … inbound legs | Stepper moves; **Actions** often empty — wait for runner; notifications |
| `waiting_approval` | **Estimate** card, **Return option**, **Pay final** |
| `paid` | Return tracking (if doorstep return); review when done |

## Notifications

Tap bell → opens `/bookings/{id}` for colleague assigned, on the way, trip share, handover.
Tap bell → **Repair approval needed** opens `/bookings/{id}/work-approval`; other booking alerts open `/bookings/{id}`.
## Demo

| Email | Password |
|-------|----------|
| `customer@demo.com` | `Customer@123` |

## Billing page (separate tab)

`/bookings/{id}/billing` — bill summary, estimate lines, pay panels.