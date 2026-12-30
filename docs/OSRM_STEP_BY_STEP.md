# OSRM setup — step-by-step (development)

Use this order. You can run the app **before** local OSRM is ready (Step 2 shortcut).

## Step 0 — Prerequisites

| Requirement | Check |
|-------------|--------|
| Docker Desktop | Running (`docker ps` works) |
| `backend/.env` | See Step 1 |
| Backend + frontend | Step 5 |

## Step 1 — Backend logistics env

In `backend/.env`:

```env
OSRM_ROUTING_URL=http://localhost:5000
LOGISTICS_USE_ROAD_DISTANCE=true
LOGISTICS_RATE_PER_KM=4
```

**While local OSRM is not built yet**, use public OSRM so road km works immediately:

```env
OSRM_ROUTING_URL=https://router.project-osrm.org
```

After Step 4 succeeds, switch back to `http://localhost:5000`.

## Step 2 — (Optional shortcut) Skip local map download

No Docker map build. Keep `OSRM_ROUTING_URL=https://router.project-osrm.org`, start backend + frontend (Step 5). Pickup/drop fees use road km via the public server (fine for dev).

## Step 3 — Download & build regional road graph (one time)

Geofabrik provides **India Southern Zone** (~535 MB) — includes Chennai / Tamil Nadu roads.

From project root (**PowerShell**):

```powershell
cd C:\Bike_Service_APP
.\scripts\prepare-osrm.ps1
```

This will:

1. Download `southern-zone-latest.osm.pbf` → `osrm/data/`
2. Run `osrm-extract` → `partition` → `customize` in Docker
3. Produce `osrm/data/southern-zone-latest.osrm` (and related files)

Expect **10–40 minutes** after download, depending on CPU/RAM.

## Step 4 — Start local OSRM on port 5000

```powershell
cd C:\Bike_Service_APP
docker compose --profile osrm up -d osrm
.\scripts\verify-osrm.ps1
```

Set in `backend/.env`:

```env
OSRM_ROUTING_URL=http://localhost:5000
```

Restart Django if it was already running.

## Step 5 — Start the application

**All-in-one (new windows):**

```powershell
cd C:\Bike_Service_APP
.\scripts\start-dev.ps1 -WithOsrm
```

**Manual:**

```powershell
# Terminal 1 — API
cd C:\Bike_Service_APP\backend
.\.venv\Scripts\Activate.ps1
python manage.py runserver 127.0.0.1:8000

# Terminal 2 — UI
cd C:\Bike_Service_APP\frontend
npm run dev
```

Open http://localhost:5173 · API http://127.0.0.1:8000/api/docs/

## Step 6 — Verify in the product

1. Book **Pickup from my location** with a Chennai pin.
2. Mechanic accepts → booking shows **pickup fee** (road km × ₹4).
3. After service, choose return option → **drop fee** updates.
4. Map card on booking detail should show **~X km by road**.

If OSRM fails, backend logs a warning and uses straight-line km as fallback.

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `prepare-osrm.ps1` 404 | Fixed: use Southern Zone URL (re-pull latest scripts) |
| `unexpectedEOF` during extract | Docker ran out of memory — **Docker Desktop → Settings → Resources → Memory → 8 GB+**, then `.\scripts\clean-osrm-build.ps1` and re-run `prepare-osrm.ps1` (PBF is kept) |
| `.osrm.ebg not found` | Extract did not finish — clean + rebuild as above |
| `osrm` container exits | Run Step 3 until complete; `osrm/data/southern-zone-latest.osrm` **and** `.osrm.ebg` must exist |
| Connection refused :5000 | `docker compose --profile osrm up -d osrm` |
| Slow first route | Normal after cold start |

More detail: [`OSRM_SETUP.md`](OSRM_SETUP.md) · fees flow: [`LOGISTICS_WORKFLOW.md`](LOGISTICS_WORKFLOW.md)