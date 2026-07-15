@echo off
setlocal
set ELECTRON_RUN_AS_NODE=
cd /d "%~dp0studio"

if not exist "node_modules" (
  echo Installing dependencies. Please wait...
  call npm install
)

start "Card News Studio" cmd /k npm start

exit
