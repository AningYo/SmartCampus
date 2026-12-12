@echo off
setlocal
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\Start-SmartCampus.ps1" %*
set "SmartCampusExit=%ERRORLEVEL%"
echo.
echo SmartCampus stopped. Exit code: %SmartCampusExit%
pause
exit /b %SmartCampusExit%
