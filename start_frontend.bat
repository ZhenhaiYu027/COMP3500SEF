@echo off
setlocal
cd /d "%~dp0"

set "PYTHON_CMD="
if exist ".venv\Scripts\python.exe" set "PYTHON_CMD=.venv\Scripts\python.exe"
if not defined PYTHON_CMD (
    python -c "import sys" >nul 2>nul
    if not errorlevel 1 set "PYTHON_CMD=python"
)
if not defined PYTHON_CMD (
    py -3 -c "import sys" >nul 2>nul
    if not errorlevel 1 set "PYTHON_CMD=py -3"
)
if not defined PYTHON_CMD (
    if exist "%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe" (
        set "PYTHON_CMD=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\python.exe"
    )
)
if not defined PYTHON_CMD (
    echo Python 3.11 or newer was not found.
    pause
    exit /b 1
)

echo Serving Frontend-api at http://127.0.0.1:5500/
echo Open:
echo   http://127.0.0.1:5500/login.html?api=http://127.0.0.1:8787/api
echo.
%PYTHON_CMD% -m http.server 5500 --bind 127.0.0.1 --directory Frontend-api
pause
