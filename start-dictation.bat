@echo off
setlocal
cd /d "%~dp0"

if not exist "backend\.venv\Scripts\python.exe" (
    echo [ERROR] backend\.venv not found. Run setup.bat first.
    exit /b 1
)

echo Checking AI Voice Studio backend on http://127.0.0.1:8000 ...
powershell -NoProfile -Command "try { Invoke-RestMethod 'http://127.0.0.1:8000/api/health' -TimeoutSec 3 | Out-Null; exit 0 } catch { exit 1 }"
if errorlevel 1 (
    echo [WARN] Backend is not running yet. Start it with start.bat first!
    exit /b 1
)

echo Starting Windows Global Voice Dictation Companion (Ctrl+Space)...
"backend\.venv\Scripts\python.exe" "companion\dictation_client.py"
exit /b %ERRORLEVEL%
