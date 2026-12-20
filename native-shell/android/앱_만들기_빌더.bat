@echo off
chcp 65001 >nul
start "" /B pythonw "%~dp0apk_builder_web.py"
exit /b 0
