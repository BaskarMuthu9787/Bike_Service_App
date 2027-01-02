# Start Bike_Service_APP local dev (Windows PowerShell)
# Usage:
#   .\scripts\start-dev.ps1              # backend + frontend (assumes OSRM already up or will fallback)
#   .\scripts\start-dev.ps1 -WithOsrm   # also start OSRM on :5000

param(
    [switch]$WithOsrm
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$VenvPy = Join-Path $Backend ".venv\Scripts\python.exe"

if ($WithOsrm) {
    $osrmFile = Join-Path $Root "osrm\data\southern-zone-latest.osrm"
    if (-not (Test-Path $osrmFile)) {
        Write-Host "OSRM data missing. Run: .\scripts\prepare-osrm.ps1" -ForegroundColor Yellow
        exit 1
    }
    Write-Host "Starting OSRM on http://localhost:5000 ..."
    Push-Location $Root
    docker compose --profile osrm up -d osrm
    Pop-Location
}

if (-not (Test-Path $VenvPy)) {
    Write-Host "Creating venv and installing backend requirements..."
    Push-Location $Backend
    python -m venv .venv
    .\.venv\Scripts\pip.exe install -r requirements.txt
    Pop-Location
}

# After an update the package lists change. Install them once, before anything starts.
function Update-Packages($List, $Mark, $Name, [scriptblock]$Install) {
    $Now = (Get-FileHash $List -Algorithm SHA256).Hash
    if ((Test-Path $Mark) -and ((Get-Content $Mark -Raw).Trim() -eq $Now)) { return }
    Write-Host "Updating $Name packages (only after a change)..."
    & $Install
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Could not update the $Name packages. Close every old app window, then run this script again." -ForegroundColor Red
        exit 1
    }
    Set-Content -Path $Mark -Value $Now
}

Update-Packages (Join-Path $Backend "requirements.txt") (Join-Path $Backend ".venv\installed-requirements.txt") "backend" {
    & $VenvPy -m pip install --quiet --disable-pip-version-check -r (Join-Path $Backend "requirements.txt")
}

Write-Host "Applying database migrations..."
Push-Location $Backend
& $VenvPy manage.py migrate --noinput
$migrateExit = $LASTEXITCODE
Pop-Location
if ($migrateExit -ne 0) {
    Write-Host "Migrations failed. Fix the error above, then run this script again." -ForegroundColor Red
    exit 1
}

Write-Host "Starting Django API on http://127.0.0.1:8000 ..."
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$Backend'; if (Test-Path .\.venv\Scripts\Activate.ps1) { .\.venv\Scripts\Activate.ps1 }; python manage.py runserver 127.0.0.1:8000"
)

# Request timeouts, payment disputes and refund reminders (Docker uses celery-beat for this).
Write-Host "Starting booking timers (every 60 seconds) ..."
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$Backend'; if (Test-Path .\.venv\Scripts\Activate.ps1) { .\.venv\Scripts\Activate.ps1 }; python manage.py run_booking_timers --every 60"
)

Update-Packages (Join-Path $Frontend "package-lock.json") (Join-Path $Frontend "node_modules\.installed-lock.txt") "frontend" {
    Push-Location $Frontend
    npm install --no-audit --no-fund
    Pop-Location
}

Write-Host "Starting Vite on http://localhost:5173 ..."
Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-Command",
    "Set-Location '$Frontend'; npm run dev"
)

Write-Host ""
Write-Host "App:     http://localhost:5173"
Write-Host "API:     http://127.0.0.1:8000/api/docs/"
Write-Host "OSRM:    http://localhost:5000 (see backend/.env OSRM_ROUTING_URL)"
Write-Host "MinIO:   ensure datalakehouse or docker minio on :9000 if USE_S3=true"