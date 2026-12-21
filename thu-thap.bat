@echo off
cd /d "%~dp0"
node scripts\collect.mjs --background
echo Dang thu thap du lieu. Muon dung: mo dung-thu-thap.bat
ping -n 4 127.0.0.1 >nul
