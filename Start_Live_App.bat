@echo off
title TradeOracle AI - Real-time Live Market Terminal
cd /d "%~dp0"
echo ================================================================
echo   TradeOracle AI - Live NSE / BSE Market Feed Server
echo ================================================================
echo.
echo   1. Starting background live data engine on http://localhost:3300...
echo   2. Opening browser to live dashboard...
echo.
echo   [Leave this window open to receive real-time market ticks]
echo   [Press Ctrl+C to stop server]
echo ================================================================
start "" "http://localhost:3300"
node live_server.js
