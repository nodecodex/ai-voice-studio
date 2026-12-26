@echo off
setlocal
cd /d "%~dp0"

if not defined CARGO_TARGET_DIR set "CARGO_TARGET_DIR=C:\cargo-target\ai-voice-studio"
if not defined CARGO_BUILD_JOBS set "CARGO_BUILD_JOBS=2"

echo Starting AI Voice Studio Desktop (Tauri 2 + Vite)...
echo CARGO_TARGET_DIR=%CARGO_TARGET_DIR%
echo CARGO_BUILD_JOBS=%CARGO_BUILD_JOBS%

call "%~dp0desktop\node_modules\.bin\tauri.cmd" dev
endlocal
