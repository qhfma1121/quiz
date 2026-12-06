#!/bin/bash
cd "$(dirname "$0")" || exit 1
if ! command -v node > /dev/null; then
  echo ""; echo "  Node.js가 없어요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요."; echo ""
  read -n 1 -s -r -p "  아무 키나 누르면 닫혀요"; exit 1
fi
CF=cloudflared
if ! command -v cloudflared > /dev/null; then
  CF="$PWD/tools/cloudflared"
  if [ ! -x "$CF" ]; then
    echo "  처음 한 번만 터널 프로그램(Cloudflare)을 내려받아요..."
    mkdir -p tools
    ARCH=$(uname -m); [ "$ARCH" = "arm64" ] && A=arm64 || A=amd64
    curl -L --fail -o tools/cf.tgz "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-$A.tgz" \
      && tar -xzf tools/cf.tgz -C tools && rm -f tools/cf.tgz && chmod +x tools/cloudflared \
      || { echo "  내려받지 못했어요. 인터넷 연결을 확인하고 다시 실행해 주세요."; exit 1; }
  fi
fi
(cd server && HOST=127.0.0.1 TRUST_PROXY=1 node --disable-warning=ExperimentalWarning server.js) &
SERVER=$!
trap 'kill $SERVER 2>/dev/null' EXIT
sleep 3
echo ""
echo "  ============================================================"
echo "   잠시 뒤 아래에 https://○○○.trycloudflare.com 주소가 나와요."
echo "   그 주소를 친구에게 보내면 돼요. 이 창을 닫으면 접속이 끊겨요."
echo "   운영자 설치 키는 위쪽 서버 안내에 나와 있어요."
echo "  ============================================================"
echo ""
"$CF" tunnel --no-autoupdate --url http://127.0.0.1:8080
