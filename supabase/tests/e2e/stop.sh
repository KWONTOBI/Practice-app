#!/usr/bin/env bash
# 이 폴더에서 켠 것만 끔 (run/server.pid 의 서버, run/pgdir 의 Postgres). 다른 사람 것은 건드리지 않음.
#   bash stop.sh          둘 다      bash stop.sh server   서버만
set -uo pipefail
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
if [ -f "$E2E/run/server.pid" ]; then
  pid="$(cat "$E2E/run/server.pid")"
  # 번호가 다른 프로그램에 다시 쓰였을 수 있으니 이 폴더의 server.js 인지 확인
  if [ "$(readlink "/proc/$pid/cwd" 2>/dev/null)" = "$E2E" ] && tr '\0' ' ' < "/proc/$pid/cmdline" | grep -q 'server.js'; then kill "$pid" && echo "서버 끔 ($pid)"; fi
  rm -f "$E2E/run/server.pid"
fi
[ "${1:-}" = server ] && exit 0
D="$(cat "$E2E/run/pgdir" 2>/dev/null || true)"
case "$D" in /tmp/pp-e2e-*) ;; *) exit 0 ;; esac
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
AS() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
AS "$BIN/pg_ctl" -D "$D" -m immediate -w stop >/dev/null 2>&1 && echo "Postgres 끔 ($D)"
rm -rf "$D"; rm -f "$E2E/run/pgdir" "$E2E/run/pgport"
