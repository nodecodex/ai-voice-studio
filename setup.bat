@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo ========================================================
echo   AI Voice Studio - Windows 11 Setup
echo ========================================================
echo.

REM 1. Check prerequisites
where ffmpeg >nul 2>&1
if errorlevel 1 (
    echo [ERROR] FFmpeg not found on PATH. Install FFmpeg before continuing:
    echo         winget install Gyan.FFmpeg
    exit /b 1
)
where ffprobe >nul 2>&1
if errorlevel 1 (
    echo [ERROR] ffprobe not found on PATH. Ensure FFmpeg essentials/full build is installed.
    exit /b 1
)
where node >nul 2>&1
if errorlevel 1 (
    echo [ERROR] Node.js not found on PATH. Install Node.js 20+ first.
    exit /b 1
)
echo [OK] FFmpeg, ffprobe, and Node.js detected.

REM 2. Copy .env if missing
if not exist ".env" (
    if exist ".env.example" (
        copy ".env.example" ".env" >nul
        echo [OK] Created .env from .env.example
    )
)

REM 3. Prepare directories
if not exist "models\downloaded-models\kokoro" mkdir "models\downloaded-models\kokoro"
if not exist "backend\storage\projects" mkdir "backend\storage\projects"
if not exist "backend\storage\voices" mkdir "backend\storage\voices"
if not exist "backend\storage\outputs" mkdir "backend\storage\outputs"
echo [OK] Storage and model directories ready.

REM 4. Create Python 3.11 venv and install backend dependencies
where uv >nul 2>&1
if not errorlevel 1 (
    if not exist "backend\.venv\Scripts\python.exe" (
        echo [STEP] Creating Python 3.11 virtual environment with uv...
        uv venv --python 3.11 "backend\.venv"
        if errorlevel 1 exit /b 1
    )
    echo [STEP] Installing core backend + Kokoro ONNX dependencies...
    uv pip install --python "backend\.venv\Scripts\python.exe" -r "backend\requirements.txt" -r "backend\requirements-kokoro.txt"
    if errorlevel 1 exit /b 1
) else (
    if not exist "backend\.venv\Scripts\python.exe" (
        echo [STEP] Creating Python virtual environment...
        python -m venv "backend\.venv"
        if errorlevel 1 exit /b 1
    )
    echo [STEP] Installing core backend + Kokoro ONNX dependencies...
    "backend\.venv\Scripts\python.exe" -m pip install --upgrade pip
    "backend\.venv\Scripts\python.exe" -m pip install -r "backend\requirements.txt" -r "backend\requirements-kokoro.txt"
    if errorlevel 1 exit /b 1
)
echo [OK] Backend environment ready.

REM 5. Optional guided model download (never auto-downloads without confirmation)
if not exist "models\downloaded-models\kokoro\kokoro-v1.0.onnx" (
    echo.
    echo [MODEL] Kokoro v1.0 ONNX FP32 weights are ~337 MB total (Apache 2.0 / MIT).
    echo         Alternatives: FP16 (~196 MB) or INT8 (~115 MB).
    set /p DL_KOKORO="Download Kokoro v1.0 FP32 now? [y/N]: "
    if /I "!DL_KOKORO!"=="y" (
        "backend\.venv\Scripts\python.exe" "scripts\download_kokoro.py" --variant fp32
        if errorlevel 1 exit /b 1
    ) else (
        echo [SKIP] Run later: backend\.venv\Scripts\python.exe scripts\download_kokoro.py --variant fp32
    )
) else (
    echo [OK] Kokoro v1.0 ONNX weights already present.
)

REM 6. Install & build frontend
echo.
echo [STEP] Installing and building Next.js frontend...
pushd "frontend"
where pnpm >nul 2>&1
if not errorlevel 1 (
    call pnpm install
    if errorlevel 1 (popd & exit /b 1)
    call pnpm build
    if errorlevel 1 (popd & exit /b 1)
) else (
    call npm install
    if errorlevel 1 (popd & exit /b 1)
    call npm run build
    if errorlevel 1 (popd & exit /b 1)
)
popd
echo [OK] Frontend built cleanly.

REM 7. Quick hardware compatibility report
echo.
echo [CHECK] Running compatibility summary...
pushd "backend"
".venv\Scripts\python.exe" -c "from app.core.config import get_settings; from app.core.hardware import inspect_hardware; r=inspect_hardware(get_settings()); print(f'RAM free: {r.ram_available_gb}/{r.ram_total_gb} GB | Models disk free: {r.models_disk_free_gb} GB | Device: {r.recommended_device}'); [print('WARNING:', w) for w in r.warnings]"
popd

echo.
echo ========================================================
echo   Setup complete! Run start.bat to launch the studio.
echo ========================================================
exit /b 0
