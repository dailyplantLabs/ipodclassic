@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -STA -File "%~dp0build_custom_apk.ps1"
if errorlevel 1 pause
