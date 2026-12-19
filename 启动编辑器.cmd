@echo off
chcp 65001 >nul
setlocal
node "%~dp0scripts\launcher.mjs" start %*
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" (
  echo.
  pause
) else (
  timeout /t 2 /nobreak >nul
)
exit /b %CODE%
