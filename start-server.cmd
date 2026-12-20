@echo off
rem 双击入口:调用 start-server.ps1(PowerShell 脚本,含旧进程清理)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-server.ps1"
pause
