@echo off
rem Hidden Shelf: like start.bat, but phones and tablets on the same home Wi-Fi can open it too (serve.py --lan).
rem The window shows the address to type on the phone. Use it on your home network only.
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
echo Hidden Shelf is starting at http://localhost:%PORT% (also on your home network)
echo Your browser opens by itself. Leave this window open while you use it. Close it to stop.
%PY% serve.py %PORT% --lan
echo.
echo The server stopped. If you saw "address already in use", Hidden Shelf may already be running: open http://localhost:%PORT%
pause
