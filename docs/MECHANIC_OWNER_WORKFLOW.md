# Mechanic owner workflow

Workshop **owner** (not colleague): accepts jobs, estimates, payments, team, return start.

## Setup

1. Login → `/mechanic`
2. Admin **approval** required before **Go online**
3. Set **UPI ID** on dashboard (customers pay this VPA)

## Accept → fulfil

1. **Nearby jobs** — `/mechanic/requests` → Accept
2. **Pickup inbound** (owner or assign colleague):
   - `accepted` → `on_the_way` → `vehicle_picked_up` → `on_the_way_to_workshop` → `in_service`
3. **In workshop** — **Repair approval** (`/bookings/:id/work-approval`): send inspection list → customer notified → after approvals, do work only on **Do now** items
4. Submit **final estimate** (billing tab or **Bill from approved list only**)
5. **Confirm UPI** when customer reports final (and advance if pending)

## Workshop team & run paths

See **[WORKSHOP_RUN_PATHS.md](WORKSHOP_RUN_PATHS.md)** (Path A solo / B colleague / C owner fallback).

- **Path A — Solo:** no team → use **Actions** only (no assign).
- **Path B — Delegate:** assign colleague → they accept → **Mark paid to colleague** when done.
- **Path C — Fallback:** **I'll handle pickup/return myself** on booking (cancels colleague leg) → **Actions**.
- `/mechanic/team` — colleagues; **Off today** or **Deactivate** when unavailable.

## Return (doorstep, after `paid`)

1. **Start return delivery** → `return_from_workshop`
2. Assign return colleague optional
3. Colleague or owner: `return_on_the_way` → `return_delivered`
4. Owner: **Mark closed**

Collect at workshop: `paid` → **Mark closed** (no return legs).

## Demo owner

| Email | Password |
|-------|----------|
| `mechanic@demo.com` | `Mechanic@123` |