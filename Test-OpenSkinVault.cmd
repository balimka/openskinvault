@echo off
setlocal
cd /d "%~dp0"
rem Use the local development build and the normal desktop profile.
rem Never install or publish a package from this shortcut.
if not exist "node_modules\electron\dist\electron.exe" (
  echo Run npm ci in the OpenVault folder first.
  goto failed
)
if not exist "dist\index.html" (
  call npm.cmd run build
  if errorlevel 1 goto failed
)
start "OpenSkinVault" /D "%~dp0." "%~dp0node_modules\electron\dist\electron.exe" .
if not errorlevel 1 exit /b 0
:failed
echo Could not launch the local test build.
pause
exit /b 1
