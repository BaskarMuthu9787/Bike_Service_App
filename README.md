# Chennai BikeCare — Bike Service Booking Platform

Production-ready two-wheeler service booking platform for Chennai, inspired by Urban Company workflows.

**Workflow docs:** Markdown index [`docs/WORKFLOW_INDEX.md`](docs/WORKFLOW_INDEX.md) · Visual guide [`docs/Chennai_BikeCare_Application_Workflow.html`](docs/Chennai_BikeCare_Application_Workflow.html) (Mermaid diagrams, colleague/return/billing sections, sample walkthrough).

## Stack

| Layer | Tech |
|-------|------|
| Frontend | React 19, TypeScript, Vite, Redux Toolkit + RTK Query, React Router, Tailwind CSS, MUI, Leaflet, React Hook Form |
| Backend | Python 3.12, Django 5, DRF, SimpleJWT, Channels, Celery, Redis, PostgreSQL |
| Payments | Razorpay (signature verification, advance/final, refunds, PDF invoices) |
| Storage | Local media or S3/MinIO |
| DevOps | Docker Compose, Nginx, GitHub Actions |

## Features

- **Customer:** OTP/email auth, multi-bike garage, service requests with GPS/map, nearby mechanics, live status, chat, Razorpay pay, invoices, reviews
- **Mechanic:** Profile + admin approval, online/offline, nearby jobs, status workflow, estimates, earnings
- **Admin:** KPIs, mechanic approval, analytics, CSV export, GST config

### Booking status flow

`Requested → Accepted → On The Way → Vehicle Picked Up → In Service → Waiting Approval → Completed → Payment Pending → Paid → Closed`

## Quick start (local, SQLite)

### One command (Windows) — backend + frontend + optional OSRM

**Step-by-step (read first):** [`docs/OSRM_STEP_BY_STEP.md`](docs/OSRM_STEP_BY_STEP.md)

**Quick path — app first, local OSRM later:** in `backend/.env` set `OSRM_ROUTING_URL=https://router.project-osrm.org`, then `.\scripts\start-dev.ps1` (no `-WithOsrm`).

**Local OSRM on :5000** (one-time map build, then start):

```powershell
cd C:\Bike_Service_APP
.\scripts\prepare-osrm.ps1          # Southern Zone PBF + Docker build
docker compose --profile osrm up -d osrm
.\scripts\verify-osrm.ps1
# backend/.env → OSRM_ROUTING_URL=http://localhost:5000
.\scripts\start-dev.ps1 -WithOsrm
```

```env
OSRM_ROUTING_URL=http://localhost:5000
LOGISTICS_USE_ROAD_DISTANCE=true
LOGISTICS_RATE_PER_KM=4
```

Also: [`docs/OSRM_SETUP.md`](docs/OSRM_SETUP.md) · [`docs/LOGISTICS_WORKFLOW.md`](docs/LOGISTICS_WORKFLOW.md)

### Backend (manual)

**Windows (PowerShell) — recommended for local dev**

```powershell
cd C:\Bike_Service_APP\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
$env:USE_SQLITE = "true"
$env:CHANNEL_INMEMORY = "true"
python manage.py migrate
# Without activating venv you can also use:
# .\.venv\Scripts\python.exe manage.py migrate
# .\migrate.ps1
python manage.py seed_data
python manage.py seed_payment_samples   # optional: demo invoices
python manage.py seed_shop_owner        # optional: shop@demo.com (also in seed_data)
python manage.py runserver
```

**Cmd.exe**

```bat
cd backend
.\.venv\Scripts\activate.bat
set USE_SQLITE=true
set CHANNEL_INMEMORY=true
python manage.py migrate
python manage.py seed_data
python manage.py runserver
```

If `seed_shop_owner` fails with **relation "parts_shopownerprofile" does not exist**, you are on Postgres (or an old DB) without migrations — run **`python manage.py migrate`** first, or use **`USE_SQLITE=true`** as above.

**Frontend** (second terminal):

```powershell
cd C:\Bike_Service_APP\frontend
npm install
npm run dev
```

API docs: http://localhost:8000/api/docs/

App: http://localhost:5173 (frontend) · API: http://localhost:8000/api/docs/

### Demo accounts

| Role | Email | Password |
|------|-------|----------|
| Admin | admin@bikeservice.chennai | Admin@12345 |
| Customer | customer@demo.com | Customer@123 |
| Mechanic | mechanic@demo.com | Mechanic@123 |
| Shop owner | shop@demo.com | Shop@123 |
| Super admin | superadmin@bikeservice.chennai | SuperAdmin@12345 |

Super admin UI: `/super-admin` — platform-wide monitoring (users, shops, bookings, lifecycle activity). Seed: `python manage.py seed_super_admin`.

OTP login prints the code to the backend console when `SMS_PROVIDER=console`.

### Shop inventory (CSV / Excel / PDF / image)

Shop owners (`/shop` → **Stock**) can upload:

- **CSV / Excel** — parsed immediately into a review table, then submit to save.
- **PDF / image** — file is stored (local `media/` or MinIO when `USE_S3=true`), extracted asynchronously (or inline when `CELERY_TASK_ALWAYS_EAGER=true` / SQLite dev), then the same review → submit flow applies. Low-confidence OCR rows are highlighted in the UI.

**Image OCR** requires [Tesseract](https://github.com/tesseract-ocr/tesseract) on the server (`pytesseract` Python package is in `requirements.txt`). **PDF** parsing uses `pdfplumber`.

**Sample PDF for testing** (valid file with SKU table):

```
backend/fixtures/samples/shop-inventory-sample.pdf
```

Regenerate anytime:

```powershell
cd backend
python manage.py generate_sample_inventory_pdf
```

Do not use placeholder files named `.pdf` that are not real PDFs (e.g. text or `%PDF-1.4 fake` bytes) — upload will fail with `No /Root object!`.

For production file storage, set in `.env`:

```env
USE_S3=true
AWS_ACCESS_KEY_ID=minioadmin
AWS_SECRET_ACCESS_KEY=minioadmin
AWS_STORAGE_BUCKET_NAME=bike-service-media
AWS_S3_ENDPOINT_URL=http://localhost:9000
```

## Docker Compose

```bash
cp .env.example .env
# Set USE_SQLITE=False and POSTGRES_HOST=db in .env for containers
docker compose up --build
```

- App via Nginx: http://localhost
- Frontend: http://localhost:3000
- API: http://localhost:8000
- Swagger: http://localhost:8000/api/docs/
- MinIO console: http://localhost:9001

## Project structure

```
Bike_Service_APP/
├── backend/                 # Django project
│   ├── apps/
│   │   ├── accounts/        # Auth, OTP, users
│   │   ├── bikes/
│   │   ├── mechanics/
│   │   ├── bookings/        # Workflow + WebSockets
│   │   ├── payments/        # Razorpay + invoices
│   │   ├── chat/
│   │   ├── notifications/   # In-app, email, FCM/SMS stubs
│   │   ├── reviews/
│   │   ├── reports/
│   │   └── core/
│   ├── config/
│   └── requirements.txt
├── frontend/                # Vite React app
├── nginx/
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Payments

Without Razorpay keys the API creates `order_dev_*` orders and accepts a signed-dev verification from the frontend (local only). Set `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` for real checkout.

## Parts marketplace (pilot)

Optional layer for comparing **nearby spare-part shops** (price, stock, distance). It does **not** change booking status, payments, or mechanic workflows.

- Seed demo shops: `cd backend && python manage.py seed_parts` (also runs from `seed_data`).
- APIs: `GET /api/v1/parts/search/?lat=&lng=&q=`, `GET /api/v1/parts/bookings/<id>/suggestions/` (customer on that booking).
- Customer UI: **Parts nearby** in the nav (`/parts`), plus **Buy parts nearby** on booking detail when the estimate includes spare parts.
- **Shop owners** (`shop_owner` role): portal at `/shop` — manage stock/prices, discount rules, record sales to mechanics (builds purchase history).
- Demo shop owner: `shop@demo.com` / `Shop@123` (Velachery Spares, approved). Seed: `python manage.py seed_shop_owner`.
- Shop owners can bulk-import **SKU catalog** via CSV/Excel under **Shop → Stock & prices** (columns: `sku`, `name`, `price`, `quantity`, `unit`; extra columns stored as JSON). Admins see all shops at `/admin` (SKU table).
- Mechanics see **discounted prices** on **Parts nearby** when their purchase history at a shop meets discount rules.
- Admin approves new shops via Django admin (`ShopOwnerProfile`) or `POST /api/v1/parts/shop/owners/<id>/approve/`.
- Admin can still maintain catalog via Django admin (`PartShop`, `ShopStock`).
- Set `PARTS_MARKETPLACE_ENABLED=True` to notify customers when an estimate includes parts (in-app notification only).
- Prices and stock are admin-managed in the pilot; verify before purchase at the shop.

## Real-time

WebSocket endpoints:

- `ws://host/ws/bookings/<id>/` — status + mechanic location pings
- `ws://host/ws/chat/<booking_id>/` — in-app chat

## Tests

```bash
# Backend
cd backend && pytest

# Frontend
cd frontend && npm test
```

## Environment

See [`.env.example`](.env.example) for all secrets and toggles (DB, Redis, S3, Razorpay, FCM, SMS).

## License

Proprietary — for Chennai BikeCare deployment.
