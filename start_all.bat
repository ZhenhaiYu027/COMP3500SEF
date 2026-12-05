@echo off
setlocal
cd /d "%~dp0"

echo Starting EMVS backend and frontend in separate windows...
start "EMVS Backend" /D "%~dp0backend" cmd /k start_backend.bat
timeout /t 3 /nobreak >nul
start "EMVS Frontend" /D "%~dp0" cmd /k start_frontend.bat
timeout /t 2 /nobreak >nul
start "" "http://127.0.0.1:5500/login.html?api=http://127.0.0.1:8787/api"
