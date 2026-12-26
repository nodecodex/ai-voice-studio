@echo off
setlocal

echo Stopping AI Voice Studio services on ports 8000 and 3000...

for %%P in (8000 3000) do (
    for /f "tokens=5" %%A in ('netstat -ano ^| findstr /R /C:":%%P .*LISTENING"') do (
        echo   Stopping PID %%A (port %%P)...
        taskkill /PID %%A /T /F >nul 2>&1
    )
)

echo [OK] Stop complete.
exit /b 0
