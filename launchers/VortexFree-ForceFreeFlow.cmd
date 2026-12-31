@echo off
rem Launches VortexFree with the free-tier download flow forced even if the
rem logged-in account is flagged Premium. Use this to test the in-app browser.
cd /d "%~dp0"
set FORCE_FREE_DOWNLOADS=yes
start "" "%~dp0Vortex.exe" %*
