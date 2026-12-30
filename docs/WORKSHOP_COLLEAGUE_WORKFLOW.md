# Workshop colleague workflow

Colleagues see **only their run** (pickup to workshop, or return to customer). They do **not** see booking statuses such as in service, estimate, paid, or closed.

## What colleagues see (UI)

| Inbound (pickup run) | Return (outbound run) |
|----------------------|------------------------|
| 1. Go to customer location | 1. Collect bike at workshop |
| 2. Pick up bike at customer | 2. Go to customer location |
| 3. Bring bike to workshop | 3. Hand bike to customer |
| 4. Hand off at workshop | |

- Map link to customer / drop address  
- **Share trip** when en route (customer tracking)  
- **No** billing, estimate, full timeline, or job payment statuses  

Route: dedicated run screen on `/bookings/:id` (colleague role).

## Leg task lifecycle

```mermaid
flowchart LR
  R[Owner leg request] --> P[pending]
  P -->|accept| A[active]
  P -->|decline| X[cancelled]
  A --> S[Simplified run steps only]
  S --> C[completed]
  C --> PAY[Owner marks paid]
```

## Payment to colleague

When the run reaches handoff (`in_service` inbound or `return_delivered` outbound):

1. Leg → **`completed`**, system sets **`payout_amount`** (50% of pickup/drop fee, at least ₹50 per run; set with `COLLEAGUE_MIN_PAYOUT`).  
2. Colleague sees: *Run complete — owner will pay ₹…*  
3. Owner on booking **Workshop runs** → **Mark paid to colleague** (`POST …/confirm-leg-payout/`).  
4. Colleague **`leg_summary.total_earnings`** increases; **`pending_payout`** clears.

## Dashboard

- **`/mechanic`** — leg requests, active runs, paid vs awaiting pay  
- **`GET /mechanics/workshop/my-legs/`** — history with `payout_amount` / `payout_paid_at`  

## APIs

| Method | Path | Who |
|--------|------|-----|
| POST | `/bookings/{id}/respond-leg/` | Colleague — accept / decline |
| POST | `/bookings/{id}/confirm-leg-payout/` | Owner — `{ "assignment_id" }` |
| GET | `/mechanics/workshop/my-legs/` | Colleague |

See [MECHANIC_WORKSHOP_TEAM.md](MECHANIC_WORKSHOP_TEAM.md) · HTML §5.1–5.1b.