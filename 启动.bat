@echo off
setlocal DisableDelayedExpansion
call "%~dp0Start.bat" %*
exit /b %errorlevel%
