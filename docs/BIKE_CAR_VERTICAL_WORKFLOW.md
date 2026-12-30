# Bike & Car vertical workflow

Chennai BikeCare runs **one login** with **two customer consoles**: **Bike** (`/bike/*`) and **Car** (`/car/*`). Mechanics, shops, and admins use the same accounts; matching rules differ by vehicle type.

## Customer journey

```mermaid
flowchart TB
  subgraph Auth
    L[Login / Register]
    C{Choose vertical}
    L --> C
    C -->|Bike| BD[/bike/dashboard]
    C -->|Car| CD[/car/dashboard]
  end

  subgraph Bike_console["Bike console"]
    BD --> BG[My bikes]
    BD --> BN[/bike/bookings/new]
    BN --> BM[Nearby bike mechanics]
    BM --> BJ[Bike booking · same-day flow]
  end

  subgraph Car_console["Car console"]
    CD --> CG[My cars]
    CD --> CN[/car/bookings/new]
    CN --> CW[Nearby car garages]
    CW --> CJ[Car booking · estimated_days]
  end

  BJ --> WS[Shared job workspace /bookings/:id]
  CJ --> WS

  subgraph Job_flow["Shared status machine"]
    WS --> S1[requested → accepted → … → closed]
  end
```

## Backend rules

| Area | Bike | Car |
|------|------|-----|
| **Vehicle** | `Bike` model | `Car` model (+ segment, variant) |
| **Booking** | `vertical=bike`, `bike` FK | `vertical=car`, `car` FK, optional `estimated_days` |
| **Nearby** | `GET /mechanics/nearby/?vertical=bike` | `?vertical=car` |
| **Mechanic profile** | `serves_bike` (default true) | `serves_car` (default false) |
| **Accept / nearby jobs** | Only if mechanic `serves_*` matches booking vertical |
| **User preference** | `preferred_vertical` on `User` (PATCH `/auth/me/`) |

## Mechanic journey

```mermaid
flowchart LR
  M[Mechanic login] --> D[Mechanic dashboard]
  D --> N[Nearby requests]
  N --> F{Booking.vertical}
  F -->|bike| SB{serves_bike?}
  F -->|car| SC{serves_car?}
  SB -->|yes| A[Accept / workspace]
  SC -->|yes| A
  SB -->|no| X[Hidden from list]
  SC -->|no| X
```

Demo accounts (after `seed_data`):

- **Bike:** `mechanic@demo.com` — bike only  
- **Car:** `carmech@demo.com` — car only (`CarMech@123`)

## UI switch

Customers can toggle **Bike | Car** in the header without re-login. Bookings lists are filtered by `?vertical=` on the API.

## API quick reference

- `GET/POST /api/v1/cars/` — customer garage  
- `POST /api/v1/bookings/` — include `vertical`, `bike` or `car`, `estimated_days` for car  
- `GET /api/v1/bookings/?vertical=bike|car`  
- `GET /api/v1/mechanics/nearby/?lat=&lng=&vertical=bike|car`