@echo off
setlocal
cd /d "%~dp0"
rem Prefer the dedicated local Windows package, then a release directory build.
for %%D in ("out\local-windows\win-unpacked" "out\win-unpacked") do (
  if exist "%%~fD\OpenSkinVault.exe" (
    set "packageDir=%%~fD"
    goto packaged
  )
)
if not exist "node_modules\electron\dist\electron.exe" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd start
if not errorlevel 1 exit /b
goto failed

:packaged
if not exist "%packageDir%\resources\app.asar" (
  echo Missing resources\app.asar in "%packageDir%".
  goto failed
)
start "" /D "%packageDir%" "%packageDir%\OpenSkinVault.exe"
set "result=%errorlevel%"
if "%result%"=="0" exit /b 0
>>"out\local-launch.log" echo [%date% %time%] START returned %result% for "%packageDir%\OpenSkinVault.exe"
echo Windows START returned %result%. Details saved to out\local-launch.log.

:failed
echo OpenSkinVault could not start. Check the Windows error above.
pause
exit /b 1
