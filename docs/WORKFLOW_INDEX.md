# Chennai BikeCare — workflow documentation index

Open the **visual architecture** in a browser:

**[`Chennai_BikeCare_Application_Workflow.html`](Chennai_BikeCare_Application_Workflow.html)** — sections, Mermaid diagrams, demo accounts, sample walkthrough.

## Markdown references (by role / topic)

| Document | Audience | Topics |
|----------|----------|--------|
| [CUSTOMER_WORKFLOW.md](CUSTOMER_WORKFLOW.md) | Customer | Book, track, return option, pay, notifications |
| [WORKSHOP_RUN_PATHS.md](WORKSHOP_RUN_PATHS.md) | Workshop owner | Path A solo / B colleague / C owner self-run |
| [MECHANIC_OWNER_WORKFLOW.md](MECHANIC_OWNER_WORKFLOW.md) | Workshop owner mechanic | Accept, estimate, UPI confirm, team, return start |
| [MECHANIC_WORKSHOP_TEAM.md](MECHANIC_WORKSHOP_TEAM.md) | Owner + colleague | Leg assignment, APIs, notifications |
| [WORKSHOP_COLLEAGUE_WORKFLOW.md](WORKSHOP_COLLEAGUE_WORKFLOW.md) | Colleague | Leg request/accept, task completed vs booking closed, earnings |
| [LOGISTICS_WORKFLOW.md](LOGISTICS_WORKFLOW.md) | All (pickup mode) | Pickup/drop fees, OSRM, trip share |
| [RETURN_DELIVERY_WORKFLOW.md](RETURN_DELIVERY_WORKFLOW.md) | Owner + colleague + customer | Post-payment return statuses |
| [WORK_REPAIR_APPROVAL.md](WORK_REPAIR_APPROVAL.md) | Customer + owner | Inspection list, approve/defer repairs |
| [BILLING_ESTIMATE_PAYMENTS.md](BILLING_ESTIMATE_PAYMENTS.md) | Customer + owner | Final estimate, totals, advance/final UPI |
| [WORKFLOW_BILLING_JOURNEY.md](WORKFLOW_BILLING_JOURNEY.md) | Customer + owner | Step-by-step: bill → delivery method → pay → handover |
| [BIKE_CAR_VERTICAL_WORKFLOW.md](BIKE_CAR_VERTICAL_WORKFLOW.md) | Customer + mechanic | Bike vs car consoles |
| [SHOP_OWNER_WORKFLOW.md](SHOP_OWNER_WORKFLOW.md) | Shop owner | Inventory, discounts, sales |
| [CHAT_MEDIA.md](CHAT_MEDIA.md) | Customer + mechanic | Booking chat attachments |

## Key UI routes

| Route | Who |
|-------|-----|
| `/bike/*` or `/car/*` | Customer vertical consoles |
| `/bookings/:id` | Shared job workspace (chat, map, status) |
| `/bookings/:id/billing` | Billing, estimate, UPI (new tab) |
| `/bookings/:id/work-approval` | Inspection list — mechanic send / customer approve |
| `/mechanic`, `/mechanic/team`, `/mechanic/requests` | Owner mechanic |
| `/shop` | Shop owner portal |

## Seed commands

```bash
cd backend
python manage.py seed_data
python manage.py seed_mechanic_colleague   # colleague@demo.com
python manage.py seed_tambaram_mechanics # optional Tambaram demos
```