# Mechanic workshop team (pickup service only)

Owners accept customer bookings as today. For **`service_mode=pickup`** only, the owner can assign **colleagues** to:

1. **Pickup inbound** — owner sends **leg request** (`pending`) → colleague **accepts** → field steps → `in_service` → leg **`completed`** (colleague task closed).
2. **Return outbound** (doorstep return only) — after `paid`, owner **Start return delivery**, assign colleague → accept → `return_from_workshop` → `return_on_the_way` → `return_delivered` → leg **`completed`**; owner later marks booking **`closed`**.

Workshop visit bookings are unchanged. Estimates, UPI, return preference, and **accept** stay with the **owner**.

## Demo accounts

After `python manage.py seed_data` and `python manage.py seed_mechanic_colleague`:

| Role | Login | Password |
|------|--------|----------|
| Owner | mechanic@demo.com | Mechanic@123 |
| Colleague | colleague@demo.com | Colleague@123 |

## API (summary)

| Method | Path | Who |
|--------|------|-----|
| GET | `/api/v1/mechanics/workshop/context/` | Mechanic |
| GET/POST | `/api/v1/mechanics/team/members/` | Owner |
| PATCH | `/api/v1/mechanics/team/members/{id}/` | Owner |
| POST | `/api/v1/bookings/{id}/assign-leg/` | Owner — body `{ "leg", "member_id" }` |

| POST | `/api/v1/bookings/{id}/confirm-leg-payout/` | Owner — `{ "assignment_id" }` when run is completed |
| POST | `/api/v1/bookings/{id}/self-run-leg/` | Owner — `{ "leg" }` Path C — cancel colleague leg, owner runs |
| PATCH | `/api/v1/mechanics/workshop/my-availability/` | Colleague — `{ "available_for_runs": true \| false }` |
## UI

- **Owner:** `/mechanic/team`, assign runners on booking detail (**Workshop runs**).
- **Colleague:** Dashboard **My runs**, assigned bookings only; no accept / estimate / start return.
- **Customer:** When a colleague is assigned, in-app notifications (bell icon) and booking detail show **Workshop pickup team** (name, phone, workshop). Live **Track on Google Maps** appears when the colleague shares their route (existing trip share + WebSocket). Owner-only pickup workflow is unchanged (no extra runner card).
- **Colleague:** Dashboard **My runs** — leg requests, earnings summary, completed leg history; accept/decline on booking; no customer-job accept / estimate / start return.
- **Customer:** After colleague **accepts**, `field_runner` and notifications show **Workshop pickup team**. Live **Track on Google Maps** when colleague shares route.

## Customer notifications

| When | What the customer gets |
|------|-------------------------|
| Colleague accepts leg (active runner) | `field_runner` on booking JSON + team card |