@echo off
chcp 65001 >nul
echo 正在啟動 DSE 文言經典互動學習伺服器...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 8080
pause
