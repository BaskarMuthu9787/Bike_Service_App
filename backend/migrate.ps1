# Run migrations using the project virtualenv (no manual activate required).
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$py = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
    Write-Host "Creating virtualenv and installing dependencies..."
    python -m venv .venv
    & $py -m pip install -r requirements.txt
}
if (-not $env:USE_SQLITE) {
    Write-Host "Tip: for local SQLite dev, run: `$env:USE_SQLITE = 'true'"
}
& $py manage.py migrate @args
