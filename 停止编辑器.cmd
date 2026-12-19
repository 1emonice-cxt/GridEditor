@echo off
chcp 65001 >nul
setlocal
node "%~dp0scripts\launcher.mjs" stop %*
set "CODE=%ERRORLEVEL%"
timeout /t 2 /nobreak >nul
exit /b %CODE%
