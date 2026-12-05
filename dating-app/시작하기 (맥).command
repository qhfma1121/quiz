#!/bin/bash
cd "$(dirname "$0")/server" || exit 1
if ! command -v node > /dev/null; then
  echo ""
  echo "  Node.js가 없어요. https://nodejs.org 에서 LTS 버전을 설치한 뒤 다시 실행해 주세요."
  echo ""
  read -n 1 -s -r -p "  아무 키나 누르면 닫혀요"
  exit 1
fi
(sleep 1.5; open http://localhost:8080) &
node --disable-warning=ExperimentalWarning server.js
