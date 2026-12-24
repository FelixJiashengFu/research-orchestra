@echo off
rem Double-click to open the workbench in its own window.
setlocal
title Research Orchestra
cd /d "%~dp0"
where deno >nul 2>nul || set "PATH=%USERPROFILE%\.deno\bin;%PATH%"
where deno >nul 2>nul || goto missing
if not defined DENO_TLS_CA_STORE set "DENO_TLS_CA_STORE=system,mozilla"
set "DENO_NO_UPDATE_CHECK=1"
chcp 65001 >nul
deno run --no-config --quiet -A bridge/orchestra.ts --studio --window
if errorlevel 1 pause
exit /b

:missing
echo Research Orchestra needs Deno 2. Install it once with this command:
echo.
echo     winget install DenoLand.Deno
echo.
echo Then open this file again.
pause
exit /b 1
