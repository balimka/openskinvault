@echo off
setlocal
cd /d "%~dp0"
if exist "out\win-unpacked\OpenVault CS2.exe" (
  start "" "out\win-unpacked\OpenVault CS2.exe"
  exit /b
)
if not exist "node_modules\electron\dist\electron.exe" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd start
if not errorlevel 1 exit /b
:failed
pause
exit /b 1
