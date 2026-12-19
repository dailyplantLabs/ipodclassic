@echo off
chcp 65001 >nul
title iPod Classic Web Player
cd /d "%~dp0"

echo [iPod Classic] Starting multi-streaming server on http://127.0.0.1:5185 ...
start "" /b cmd /c "timeout /t 2 >nul && start http://127.0.0.1:5185"
python server\app.py
pause
