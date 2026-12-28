@echo off
setlocal DisableDelayedExpansion
set "ELECTRON_RUN_AS_NODE="
if /i "%~1"=="--setup-only" goto setup_only
call "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\setup-runtime.ps1"
goto result

:setup_only
call "%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\setup-runtime.ps1" -InstallOnly

:result
if not errorlevel 1 exit /b 0
echo.
echo Setup failed. Check your connection and folder permissions, then run Start.bat again.
if /i not "%~1"=="--setup-only" pause
exit /b 1
