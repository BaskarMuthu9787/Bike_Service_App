# One-time: build OSRM for India Southern Zone (Chennai / Tamil Nadu) into osrm/data/
param(
    [switch]$ForceExtract
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$DataDir = Join-Path $Root "osrm\data"
$Basename = "southern-zone-latest"
$Pbf = Join-Path $DataDir "$Basename.osm.pbf"
$Url = "https://download.geofabrik.de/asia/india/southern-zone-latest.osm.pbf"
$Image = "ghcr.io/project-osrm/osrm-backend:latest"
$Osrm = Join-Path $DataDir "$Basename.osrm"
$Ebg = Join-Path $DataDir "$Basename.osrm.ebg"

function Invoke-DockerOsrm {
    param([string]$Label, [string[]]$Args)
    Write-Host $Label -ForegroundColor Cyan
    docker run --rm -t -v "${DataDir}:/data" $Image @Args
    if ($LASTEXITCODE -ne 0) {
        Write-Host "Docker step failed (exit $LASTEXITCODE): $Label" -ForegroundColor Red
        Write-Host "If you saw 'unexpectedEOF', increase Docker Desktop -> Settings -> Resources -> Memory (8 GB+)." -ForegroundColor Yellow
        exit $LASTEXITCODE
    }
}

function Test-OsrmBuildComplete {
    return (Test-Path $Osrm) -and (Test-Path $Ebg)
}

function Remove-PartialOsrmBuild {
    Get-ChildItem -Path $DataDir -Filter "$Basename.osrm*" -ErrorAction SilentlyContinue |
        Remove-Item -Force -ErrorAction SilentlyContinue
}

Write-Host "=== OSRM prepare (Geofabrik Southern Zone) ===" -ForegroundColor Cyan
Write-Host "Output: $DataDir"
Write-Host "Tip: Allocate at least 8 GB RAM to Docker Desktop before extract (Southern Zone is large)." -ForegroundColor DarkYellow
Write-Host ""

try {
    docker version | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "docker version failed" }
} catch {
    Write-Host "Docker is not running or not installed. Start Docker Desktop and retry." -ForegroundColor Red
    exit 1
}

New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

if (Test-OsrmBuildComplete -and -not $ForceExtract) {
    Write-Host "OSRM build already complete. Use -ForceExtract to rebuild." -ForegroundColor Green
    exit 0
}

if (-not (Test-Path $Pbf)) {
    Write-Host "[1/4] Downloading $Basename.osm.pbf (~535 MB)..."
    Write-Host "      $Url"
    try {
        Invoke-WebRequest -Uri $Url -OutFile $Pbf -UseBasicParsing
    } catch {
        Write-Host "Download failed: $_" -ForegroundColor Red
        exit 1
    }
} else {
    Write-Host "[1/4] Using existing PBF ($([math]::Round((Get-Item $Pbf).Length / 1MB)) MB)"
}

if ($ForceExtract -or -not (Test-Path $Osrm)) {
    Write-Host "Removing partial .osrm artifacts (keeping .osm.pbf)..."
    Remove-PartialOsrmBuild
}

Write-Host "[2/4] Pulling OSRM image..."
docker pull $Image
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[3/4] osrm-extract — often 5–15 min; do not close this window..."
Invoke-DockerOsrm "[3a] osrm-extract" @(
    "osrm-extract",
    "-p", "/opt/car.lua",
    "--threads", "4",
    "/data/$Basename.osm.pbf"
)

Invoke-DockerOsrm "[3b] osrm-partition" @("osrm-partition", "/data/$Basename.osrm")
Invoke-DockerOsrm "[3c] osrm-customize" @("osrm-customize", "/data/$Basename.osrm")

if (-not (Test-OsrmBuildComplete)) {
    Write-Host "Build incomplete — missing $Basename.osrm or .osrm.ebg" -ForegroundColor Red
    Write-Host "Re-run after giving Docker more memory: .\scripts\prepare-osrm.ps1" -ForegroundColor Yellow
    exit 1
}

Write-Host ""
Write-Host "[4/4] Done." -ForegroundColor Green
Write-Host "  docker compose --profile osrm up -d osrm"
Write-Host "  .\scripts\verify-osrm.ps1"
Write-Host "  backend/.env -> OSRM_ROUTING_URL=http://localhost:5000"