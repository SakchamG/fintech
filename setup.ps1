# RecoverAI Setup Script (Windows PowerShell)
$ErrorActionPreference = "Stop"

Write-Host "=== RecoverAI Setup ===" -ForegroundColor Cyan

if (-not (Test-Path "backend/.venv")) {
    Write-Host "Creating Python virtual environment..."
    python -m venv backend/.venv
}

Write-Host "Installing core Python dependencies..."
& backend/.venv/Scripts/python.exe -m pip install --upgrade pip
& backend/.venv/Scripts/python.exe -m pip install -r backend/requirements.txt

Write-Host "Installing optional AI/ML dependencies (best-effort)..."
Get-Content backend/requirements-optional.txt | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#")) {
        Write-Host "  Installing $line..."
        & backend/.venv/Scripts/python.exe -m pip install $line 2>$null
        if ($LASTEXITCODE -ne 0) {
            Write-Host "  [WARN] Optional package '$line' skipped (fallback will be used)." -ForegroundColor Yellow
        }
    }
}

Write-Host "Installing frontend dependencies..."
Push-Location frontend
npm install
Pop-Location

if (-not (Test-Path ".env") -and (Test-Path ".env.example")) {
    Copy-Item ".env.example" ".env"
    Write-Host "Created .env from .env.example (DEMO_MODE=true)." -ForegroundColor Green
}

Write-Host "Setup complete!" -ForegroundColor Green
