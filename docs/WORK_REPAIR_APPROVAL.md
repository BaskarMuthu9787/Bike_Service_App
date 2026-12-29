# Repair approval (between In service and final bill)

After the bike is **in service**, the mechanic inspects it and lists **recommended jobs** (oil, chain kit, brakes, clutch, filters, etc.) with indicative labour + parts cost. The customer picks **Do now** vs **Do later** on a **separate page** before work and final billing.

**Mandatory:** The app does not allow skipping to **waiting approval** (final bill) until the customer has approved at least one repair.

## Flow

```text
in_service
  → mechanic sends repair-proposal (7–8 lines typical)
    → customer notification (bell icon → Repair approval page)
awaiting_repair_approval
  → customer decides (≥1 approved)
in_service (approved work only)
  → mechanic completes work
  → owner marks repair_finished
  → submit final estimate → waiting_approval
  → pay → closed
```

## Notifications

| When | Customer | Mechanic |
|------|----------|----------|
| Mechanic **Send list to customer** | In-app: **Repair approval needed** → opens `/bookings/:id/work-approval` | — |
| Customer **Confirm my repairs** | — | **Customer approved repairs** |

Notification `data` includes `event: repair_approval_required` and `screen: work-approval` for deep links.

## UI

| Role | Page |
|------|------|
| Mechanic | `/bookings/:id/work-approval` — build list, **Send list to customer** |
| Customer | Same URL — **Do now** / **Do later** per line, **Confirm my repairs** |
| Both | Booking detail — **Repair approval** button; customer banner when action needed |

## API

| Method | Path | Who |
|--------|------|-----|
| POST | `/api/v1/bookings/{id}/repair-proposal/` | Owner mechanic — `{ "items": [{ work_type, description?, labour_amount, parts_amount }] }` |
| POST | `/api/v1/bookings/{id}/decide-repairs/` | Customer — `{ "decisions": [{ "id", "decision": "approve" \| "defer" }] }` |

## Work types

`oil_change`, `chain_sprocket`, `brake_shoes`, `clutch_plates`, `oil_filter`, `air_filter`, `spark_plug`, `battery`, `custom`

Final estimate auto-fills from **approved** lines when submitted with empty `items` (**Bill from approved list only**).