@echo off
setlocal
cd /d "%~dp0"

if not exist "backend\.venv\Scripts\python.exe" (
    echo [ERROR] backend\.venv not found. Run setup.bat first.
    exit /b 1
)
if not exist "frontend\node_modules" (
    echo [ERROR] frontend\node_modules not found. Run setup.bat first.
    exit /b 1
)
if not exist "frontend\.next" (
    echo [ERROR] frontend production build missing. Run setup.bat first.
    exit /b 1
)

echo Starting AI Voice Studio Backend (127.0.0.1:8000)...
start "AI Voice Studio - Backend" cmd /k "cd /d ""%~dp0backend"" && "".venv\Scripts\python.exe"" -m uvicorn app.main:app --host 127.0.0.1 --port 8000"

timeout /t 2 /nobreak >nul

echo Starting AI Voice Studio Frontend (127.0.0.1:3000)...
where pnpm >nul 2>&1
if not errorlevel 1 (
    start "AI Voice Studio - Frontend" cmd /k "cd /d ""%~dp0frontend"" && pnpm start"
) else (
    start "AI Voice Studio - Frontend" cmd /k "cd /d ""%~dp0frontend"" && npm run start"
)

echo.
echo ========================================================
echo   AI Voice Studio is starting!
echo   Frontend : http://127.0.0.1:3000
echo   Backend  : http://127.0.0.1:8000/docs
echo   Run health-check.bat to verify or stop.bat to exit.
echo ========================================================
exit /b 0
