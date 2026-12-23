@echo off
title Singapour sur telephone
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js est introuvable sur cet ordinateur : https://nodejs.org
  pause
  exit /b 1
)
node flux.mjs
if errorlevel 1 pause
