@echo off
chcp 65001 >nul
setlocal
node "%~dp0scripts\launcher.mjs" menu %*
set "CODE=%ERRORLEVEL%"
if not "%CODE%"=="0" pause
exit /b %CODE%
