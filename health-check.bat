@echo off
setlocal

echo Checking AI Voice Studio health...
powershell -NoProfile -Command "$exit=0; try { $h = Invoke-RestMethod 'http://127.0.0.1:8000/api/health' -TimeoutSec 5; Write-Host ('[OK] Backend API: ' + $h.status + ' | DB=' + $h.database_ok + ' | FFmpeg=' + $h.ffmpeg_ok + ' | ReadyModels=' + ($h.ready_models -join ',')); if ($h.warnings.Count -gt 0) { $h.warnings | ForEach-Object { Write-Host ('  [WARN] ' + $_) } } } catch { Write-Host '[FAIL] Backend API unreachable on http://127.0.0.1:8000'; $exit=1 }; try { $f = Invoke-WebRequest 'http://127.0.0.1:3000/' -UseBasicParsing -TimeoutSec 5; Write-Host ('[OK] Frontend UI: HTTP ' + $f.StatusCode + ' at http://127.0.0.1:3000') } catch { Write-Host '[FAIL] Frontend UI unreachable on http://127.0.0.1:3000'; $exit=1 }; exit $exit"
exit /b %ERRORLEVEL%
