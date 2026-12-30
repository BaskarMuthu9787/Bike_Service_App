# Doorstep pickup & return logistics

Applies **only** when the customer selects **Pickup from my location** (`service_mode = pickup`). Workshop visits do not run this flow.

## Pricing

| Leg | When calculated | Formula |
|-----|-----------------|---------|
| Pickup | Mechanic accepts (or booking created with mechanic) | Workshop → pickup pin, **₹4/km, at least ₹50**, using **driving distance** (OSRM via `apps.core.routing`; straight-line fallback if routing fails) |
| Drop | Customer chooses return option before final payment | Workshop → drop destination, **₹4/km, at least ₹50**, by road (0 if customer collects at workshop) |

Settings (`backend/.env`): `OSRM_ROUTING_URL=http://localhost:5000`, `LOGISTICS_USE_ROAD_DISTANCE=true`, `LOGISTICS_RATE_PER_KM=4`, `LOGISTICS_MIN_TRIP_FEE=50`. See [`docs/OSRM_SETUP.md`](OSRM_SETUP.md).

Fees are stored on the booking (`pickup_fee`, `drop_fee`) and included in `total_amount` / `amount_due`.

## Return options (customer, before final UPI)

1. **Collect from workshop** — `workshop_pickup` — no drop fee.
2. **Drop at original pickup address** — `return_to_pickup` — drop distance workshop → original booking lat/lng.
3. **Drop at another address** — `return_to_custom` — customer pins map, enters address, **contact name + phone** for authorized handover.

API: `POST /api/bookings/{id}/return-preference/`

## After payment

| Return option | Mechanic action | Status flow |
|---------------|-----------------|-------------|
| Workshop pickup | Customer collects; owner **Mark closed** | `paid` → `closed` |
| Doorstep return | **Start return delivery** → colleague/owner legs → owner **closed** | `paid` → `return_from_workshop` → `return_on_the_way` → `return_delivered` → `closed` |

API: `POST /api/bookings/{id}/start-return-trip/` (starts at `return_from_workshop`). See [RETURN_DELIVERY_WORKFLOW.md](RETURN_DELIVERY_WORKFLOW.md).

### Pickup inbound (to workshop)

Customer: `requested` → owner `accepted` → … → booking `closed` after full job.

Field leg (after colleague accepts): `on_the_way` → `vehicle_picked_up` → `on_the_way_to_workshop` → `in_service` → colleague leg **`completed`**.

Owner assigns leg → colleague `pending` → `POST respond-leg` accept → `active`. See [WORKSHOP_COLLEAGUE_WORKFLOW.md](WORKSHOP_COLLEAGUE_WORKFLOW.md).

## Google Maps trip sharing (pickup & return legs)

While status is **`on_the_way`** (pickup leg) or **`return_on_the_way`** (return leg), the mechanic can tap **Share trip with customer**. The app saves a Google Maps **directions** URL (mechanic’s current GPS → destination) and notifies the customer over WebSocket. The customer opens **Track on Google Maps** on the booking page.

API: `POST /api/bookings/{id}/share-trip/` with optional `latitude`, `longitude` from the browser.

Re-share after moving so the route origin updates. Full in-app live dots are not required for this flow.

## Workflow diagram

```mermaid
flowchart TD
    A[Customer books pickup service] --> B[Mechanic accepts]
    B --> C[Calculate pickup km and fee]
    C --> D[Service work in progress]
    D --> E[Estimate approved / payment pending]
    E --> F{Customer chooses return option}
    F -->|Workshop pickup| G[Drop fee = 0]
    F -->|Original address| H[Drop km to pickup pin]
    F -->|New address| I[Map pin + contact person]
    H --> J[Recalculate total with pickup + drop fees]
    G --> J
    I --> J
    J --> K[Customer pays final UPI]
    K --> L{return option?}
    L -->|Workshop| M[Customer collects at workshop]
    L -->|Doorstep drop| N[Mechanic starts return delivery]
    M --> O[Mechanic marks closed]
    N --> P[Status: return on the way]
    P --> Q[Handover to customer / contact]
    Q --> O
```

## Configuration

- Backend: `LOGISTICS_RATE_PER_KM` in `backend/config/settings.py` (default **4**).
- Database: migration `bookings.0004_booking_logistics`.