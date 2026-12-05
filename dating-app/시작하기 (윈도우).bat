@echo off
chcp 65001 > nul
title 루담 서버
where node > nul 2> nul
if errorlevel 1 (
  echo.
  echo  Node.js가 없어요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요.
  echo.
  pause
  exit /b
)
cd /d "%~dp0server"
start "" http://localhost:8080
node --disable-warning=ExperimentalWarning server.js
pause
