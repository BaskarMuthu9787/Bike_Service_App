# OSRM for road km (pickup & drop fees)

The backend calls OSRM at `OSRM_ROUTING_URL` for:

- `GET /api/v1/geo/route/` (map polylines in the UI)
- Pickup/drop **₹/km** when `LOGISTICS_USE_ROAD_DISTANCE=true`

If OSRM is down, the server falls back to straight-line distance and logs a warning.

**Follow the full ordered checklist:** [`OSRM_STEP_BY_STEP.md`](OSRM_STEP_BY_STEP.md)

## One-time map data (India Southern Zone — includes Chennai)

```powershell
.\scripts\prepare-osrm.ps1
```

Downloads `southern-zone-latest.osm.pbf` from Geofabrik (~535 MB) into `osrm/data/`, then runs `osrm-extract` → `partition` → `customize` via Docker.

## Start OSRM

```powershell
docker compose --profile osrm up -d osrm
.\scripts\verify-osrm.ps1
```

## Backend env (`backend/.env`)

```env
OSRM_ROUTING_URL=http://localhost:5000
LOGISTICS_USE_ROAD_DISTANCE=true
LOGISTICS_RATE_PER_KM=4
```

**Dev without local OSRM:** `OSRM_ROUTING_URL=https://router.project-osrm.org`