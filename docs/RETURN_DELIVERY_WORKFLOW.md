# Return delivery workflow (pickup + doorstep return)

Applies when customer chose **return to pickup address** or **return to custom address** before final payment.

## Status chain (after `paid`)

```text
paid
  → return_from_workshop   (owner: Start return delivery)
  → return_on_the_way      (runner leaves workshop with bike)
  → return_delivered       (handover to customer / contact)
  → closed                 (owner only)
```

## Roles

| Step | Owner | Colleague (if assigned) |
|------|-------|---------------------------|
| Start return (`paid` → collecting) | Yes | No |
| Collecting → on the way | Yes | Yes |
| On the way → handed over | Yes | Yes |
| Handed over → closed | Yes | No |

## Customer

- Notifications at start, on the way, trip share, handover
- **Workshop pickup team** card while return leg active
- **Track on Google Maps** when runner shares trip

## Workshop pickup return option

If customer chose **collect from workshop**: `paid` → owner **Mark closed** (no return statuses).

## API

- `POST /bookings/{id}/start-return-trip/` — owner, moves to `return_from_workshop`
- `POST /bookings/{id}/status/` — status updates per transition rules
- `POST /bookings/{id}/share-trip/` — on `return_on_the_way`