# Quick health check for local OSRM (default :5000)
param(
    [string]$BaseUrl = "http://localhost:5000"
)

$test = "$BaseUrl/route/v1/driving/80.2707,13.0827;80.2178,12.9770?overview=false"
Write-Host "GET $test"
try {
    $r = Invoke-RestMethod -Uri $test -Method Get -TimeoutSec 15
    if ($r.code -eq "Ok") {
        $km = [math]::Round($r.routes[0].distance / 1000, 2)
        Write-Host "OK — sample Chennai route ~${km} km" -ForegroundColor Green
        exit 0
    }
    Write-Host "OSRM responded but code=$($r.code)" -ForegroundColor Yellow
    exit 1
} catch {
    Write-Host "Failed: $_" -ForegroundColor Red
    Write-Host "Is the container up?  docker compose --profile osrm up -d osrm"
    exit 1
}