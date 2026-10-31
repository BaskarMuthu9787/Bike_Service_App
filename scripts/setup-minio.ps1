# Start MinIO and create the media bucket for shop inventory uploads.
$ErrorActionPreference = "Continue"
Set-Location $PSScriptRoot\..

function Test-DockerRunning {
    try {
        $null = docker info 2>&1
        return $LASTEXITCODE -eq 0
    } catch {
        return $false
    }
}

if (-not (Test-DockerRunning)) {
    Write-Host ""
    Write-Host "Docker Desktop is not running." -ForegroundColor Red
    Write-Host ""
    Write-Host "To use MinIO:" -ForegroundColor Yellow
    Write-Host "  1. Start Docker Desktop from the Start menu"
    Write-Host "  2. Wait until Docker shows 'Running'"
    Write-Host "  3. Run this script again: .\scripts\setup-minio.ps1"
    Write-Host ""
    Write-Host "To keep working WITHOUT Docker/MinIO:" -ForegroundColor Cyan
    Write-Host "  - Leave USE_S3=true and S3_FALLBACK_TO_LOCAL=true in .env (default)"
    Write-Host "  - Django will store uploads in backend\media\ until MinIO is available"
    Write-Host "  - Or set USE_S3=false in .env for local storage only"
    Write-Host ""
    exit 1
}

Write-Host "Starting MinIO (Docker)…" -ForegroundColor Cyan
docker compose up -d minio
if ($LASTEXITCODE -ne 0) {
    Write-Host "Failed to start MinIO container. Try: docker compose logs minio" -ForegroundColor Red
    exit 1
}

Write-Host "Waiting for MinIO API on http://localhost:9000 …" -ForegroundColor Cyan
$ready = $false
for ($i = 0; $i -lt 45; $i++) {
    try {
        Invoke-WebRequest -Uri "http://localhost:9000/minio/health/live" -UseBasicParsing -TimeoutSec 2 | Out-Null
        $ready = $true
        break
    } catch {
        Start-Sleep -Seconds 1
    }
}

if (-not $ready) {
    Write-Host "MinIO did not become ready in time." -ForegroundColor Red
    Write-Host "Check: docker compose logs minio" -ForegroundColor Yellow
    exit 1
}

Set-Location backend
if (Test-Path ".\.venv\Scripts\python.exe") {
    $py = ".\.venv\Scripts\python.exe"
} else {
    $py = "python"
}

& $py manage.py ensure_minio_bucket
if ($LASTEXITCODE -ne 0) {
    exit $LASTEXITCODE
}

Write-Host ""
Write-Host "MinIO is ready." -ForegroundColor Green
Write-Host "  Console: http://localhost:9001  (minioadmin / minioadmin)" -ForegroundColor Green
Write-Host "  Bucket:  bike-service-media" -ForegroundColor Green
Write-Host "Restart Django (python manage.py runserver) so uploads use MinIO." -ForegroundColor Green

