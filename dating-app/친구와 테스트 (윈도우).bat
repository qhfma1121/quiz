@echo off
chcp 65001 > nul
title 루담 - 친구와 테스트
cd /d "%~dp0"
where node > nul 2> nul
if errorlevel 1 (
  echo.
  echo  Node.js가 없어요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요.
  echo.
  pause
  exit /b
)
if not exist "tools\cloudflared.exe" (
  echo  처음 한 번만 터널 프로그램^(Cloudflare^)을 내려받아요...
  if not exist tools mkdir tools
  curl -L --fail -o "tools\cloudflared.exe" https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe
  if errorlevel 1 (
    echo  내려받지 못했어요. 인터넷 연결을 확인하고 다시 실행해 주세요.
    pause
    exit /b
  )
)
rem 터널로만 들어오게 내 컴퓨터 안(127.0.0.1)에서만 받고, 터널이 알려 주는 실제 접속 IP를 써요
set HOST=127.0.0.1
set TRUST_PROXY=1
start "루담 서버" cmd /k "cd /d ""%~dp0server"" && node --disable-warning=ExperimentalWarning server.js"
timeout /t 3 > nul
echo.
echo  ============================================================
echo   잠시 뒤 아래에 https://○○○.trycloudflare.com 주소가 나와요.
echo   그 주소를 친구에게 보내면 돼요. 이 창을 닫으면 접속이 끊겨요.
echo   운영자 설치 키는 '루담 서버' 창에 나와 있어요.
echo  ============================================================
echo.
"tools\cloudflared.exe" tunnel --no-autoupdate --url http://127.0.0.1:8080
pause
