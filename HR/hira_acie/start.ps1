# HIRA ACIE — Start both servers
# Run this from the hira_acie/ directory:
#   powershell -ExecutionPolicy Bypass -File start.ps1

$root = Split-Path -Parent $MyInvocation.MyCommand.Path

Write-Host ""
Write-Host "  ╔══════════════════════════════════════╗" -ForegroundColor Cyan
Write-Host "  ║   HIRA ACIE  —  Starting servers     ║" -ForegroundColor Cyan
Write-Host "  ╚══════════════════════════════════════╝" -ForegroundColor Cyan
Write-Host ""

# ── 1. FastAPI backend (port 8000) ────────────────────────────────────────
Write-Host "  [1/2] Starting FastAPI backend on http://localhost:8000 ..." -ForegroundColor Yellow
$apiJob = Start-Job -ScriptBlock {
    param($r)
    Set-Location $r
    python -m uvicorn api.server:app --host 0.0.0.0 --port 8000 --reload
} -ArgumentList $root

Start-Sleep -Seconds 3

# ── 2. Vite dev server (port 5173) ────────────────────────────────────────
Write-Host "  [2/2] Starting Vite frontend on http://localhost:5173 ..." -ForegroundColor Yellow
$uiJob = Start-Job -ScriptBlock {
    param($r)
    Set-Location "$r\frontend"
    npm run dev
} -ArgumentList $root

Write-Host ""
Write-Host "  ✓  Backend :  http://localhost:8000" -ForegroundColor Green
Write-Host "  ✓  Frontend:  http://localhost:5173" -ForegroundColor Green
Write-Host "  ✓  API docs:  http://localhost:8000/docs" -ForegroundColor Green
Write-Host ""
Write-Host "  Press Ctrl+C to stop both servers." -ForegroundColor DarkGray
Write-Host ""

# Keep alive + stream logs
try {
    while ($true) {
        Receive-Job $apiJob -Keep | ForEach-Object { Write-Host "  [API] $_" -ForegroundColor DarkCyan }
        Receive-Job $uiJob  -Keep | ForEach-Object { Write-Host "  [UI]  $_" -ForegroundColor DarkGreen }
        Start-Sleep -Milliseconds 500
    }
} finally {
    Stop-Job $apiJob, $uiJob
    Remove-Job $apiJob, $uiJob
    Write-Host "  Servers stopped." -ForegroundColor Gray
}
