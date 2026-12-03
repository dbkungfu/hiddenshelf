@echo off
rem Hidden Shelf: starts the app on your own PC and opens it in your browser. It also runs the game search (serve.py).
rem Needs Python (https://www.python.org/downloads/). Leave this window open while you use it, close it to stop.
cd /d "%~dp0"
set PORT=8080
set PY=
python --version >nul 2>nul && set PY=python
if not defined PY py -3 --version >nul 2>nul && set PY=py -3
if not defined PY (
  echo Python was not found.
  echo Install it from https://www.python.org/downloads/ ^(tick "Add python.exe to PATH"^), then double-click this file again.
  echo.
  pause
  exit /b 1
)
echo Hidden Shelf is starting at http://localhost:%PORT%
echo Your browser opens by itself. Leave this window open while you use it. Close it to stop.
%PY% serve.py %PORT%
echo.
echo The server stopped. If you saw "address already in use", Hidden Shelf may already be running: open http://localhost:%PORT%
pause
