@echo off
cd /d "%~dp0"
echo.> data\stop
echo Da bao dung.
ping -n 4 127.0.0.1 >nul
