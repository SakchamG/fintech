# RecoverAI Startup Script (Windows PowerShell)
$ErrorActionPreference = "Stop"

Write-Host "Starting RecoverAI Backend (FastAPI) & Frontend (Vite)..." -ForegroundColor Cyan

$backendJob = Start-Process -FilePath "backend/.venv/Scripts/python.exe" `
    -ArgumentList "-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "8000", "--reload" `
    -WorkingDirectory "backend" `
    -PassThru

$frontendJob = Start-Process -FilePath "npm.cmd" `
    -ArgumentList "run", "dev" `
    -WorkingDirectory "frontend" `
    -PassThru

Write-Host "Backend running on http://127.0.0.1:8000 (PID: $($backendJob.Id))" -ForegroundColor Green
Write-Host "Frontend running on http://localhost:5173 (PID: $($frontendJob.Id))" -ForegroundColor Green
Write-Host "Press Ctrl+C to stop (or close the spawned windows)."
