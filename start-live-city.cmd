@echo off
rem NFTVERSE live city: keep this running for nftverse.tech to be open. Close the window to rest the city.
cd /d "%~dp0"
set SITE=https://nftverse.tech
set DOOR_SITE=https://nftverse1.netlify.app
node tools\public.mjs
