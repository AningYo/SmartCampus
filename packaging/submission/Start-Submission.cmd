@echo off
setlocal
set "PSModulePath=%SystemRoot%\System32\WindowsPowerShell\v1.0\Modules"
cd /d "%~dp0"
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0packaging\submission\Start-Submission.ps1" %*
set "PixelCampusExit=%ERRORLEVEL%"
echo.
echo PixelCampus stopped. Exit code: %PixelCampusExit%
if not "%PIXELCAMPUS_NO_PAUSE%"=="1" pause
exit /b %PixelCampusExit%
