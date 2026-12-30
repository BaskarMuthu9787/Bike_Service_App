# Remove partial OSRM build files; keeps southern-zone-latest.osm.pbf
$DataDir = Join-Path (Split-Path -Parent $PSScriptRoot) "osrm\data"
Get-ChildItem -Path $DataDir -Filter "southern-zone-latest.osrm*" -ErrorAction SilentlyContinue |
    Remove-Item -Force
Write-Host "Cleared partial .osrm files in $DataDir (PBF kept)."