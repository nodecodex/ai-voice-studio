@echo off
setlocal
cd /d "%~dp0"

if not defined CARGO_TARGET_DIR set "CARGO_TARGET_DIR=C:\cargo-target\ai-voice-studio"
if not defined CARGO_BUILD_JOBS set "CARGO_BUILD_JOBS=2"

for /f "usebackq delims=" %%v in (`powershell -NoProfile -Command "(Get-Content 'src-tauri\tauri.conf.json' | ConvertFrom-Json).version"`) do set "APP_VERSION=%%v"
if not defined APP_VERSION set "APP_VERSION=0.2.0"

echo Building AI Voice Studio Desktop v%APP_VERSION% Release (NSIS)...
echo CARGO_TARGET_DIR=%CARGO_TARGET_DIR%
echo CARGO_BUILD_JOBS=%CARGO_BUILD_JOBS%

call "%~dp0desktop\node_modules\.bin\tauri.cmd" build --no-bundle
if errorlevel 1 exit /b %errorlevel%

if exist "%LOCALAPPDATA%\tauri\NSIS\makensis.exe" (
  if not exist "%CARGO_TARGET_DIR%\release\bundle\nsis" mkdir "%CARGO_TARGET_DIR%\release\bundle\nsis"
  "%LOCALAPPDATA%\tauri\NSIS\makensis.exe" /DAPP_VERSION=%APP_VERSION% "%~dp0src-tauri\installer\ai-voice-studio.nsi"
) else (
  echo NSIS not found at %LOCALAPPDATA%\tauri\NSIS\makensis.exe; skipping installer packaging.
)
endlocal
