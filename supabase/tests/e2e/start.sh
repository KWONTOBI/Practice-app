#!/usr/bin/env bash
# DB 를 켜고(또는 틀을 새로 만들고) 손으로 볼 서버 하나를 뒤에서 켬. 약 5초.
#   bash start.sh        DB + 서버(API 47800 · 앱 47801)
#   DB_ONLY=1 bash start.sh   DB 만 (run.js 는 이것만 있으면 됨. 서버는 스스로 켬)
set -euo pipefail
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; cd "$E2E"; mkdir -p run
bash stop.sh server >/dev/null
bash start-db.sh
[ -n "${DB_ONLY:-}" ] && exit 0
[ -f web/index.html ] || { echo "웹 빌드가 없어요 → bash build.sh 먼저"; exit 1; }
nohup node server.js > run/server.log 2>&1 < /dev/null &
echo $! > run/server.pid
for _ in $(seq 40); do grep -q '^서버 http' run/server.log && break; kill -0 "$(cat run/server.pid)" 2>/dev/null || break; sleep 0.2; done
grep '^서버 http' run/server.log || { echo "서버가 안 켜짐"; tail -20 run/server.log; exit 1; }
