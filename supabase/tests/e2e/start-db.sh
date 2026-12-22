#!/usr/bin/env bash
# 임시 Postgres 16 을 켜고, 실제 마이그레이션을 다 넣은 틀(e2e_tpl)을 만듦. (supabase/tests/run.sh 와 같은 방식)
# 이미 켜져 있으면 끄지 않고 틀만 새로 만듦 → 마이그레이션을 고친 뒤 다시 실행하면 됨. 약 3~5초.
set -euo pipefail
E2E="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="${REPO:-$(cd "$E2E/../../.." && pwd)}"; SB="$REPO/supabase"
PORT="${E2E_PG_PORT:-55840}"
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)"
AS() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
D="$(cat "$E2E/run/pgdir" 2>/dev/null || true)"
mkdir -p "$E2E/run"
if [ -z "$D" ] || ! AS "$BIN/pg_ctl" -D "$D" status >/dev/null 2>&1; then
  D="$(mktemp -d "/tmp/pp-e2e-$PORT.XXXXXX")"; [ "$(id -u)" = 0 ] && chown postgres "$D"
  AS "$BIN/initdb" -D "$D" -A trust -U postgres -E UTF8 --locale=C.UTF-8 >/dev/null 2>&1
  AS "$BIN/pg_ctl" -D "$D" -w -l "$D/log" -o "-k $D -p $PORT -c listen_addresses='' -c max_connections=200 -c fsync=off -c full_page_writes=off" start >/dev/null
  echo "$D" > "$E2E/run/pgdir"
fi
echo "$PORT" > "$E2E/run/pgport"
P() { AS "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres "$@"; }
for db in $(P -At -c "select datname from pg_database where datname like 'e2e%'" < /dev/null); do
  P -c "drop database if exists \"$db\" with (force)" </dev/null
done
P -c "create database e2e_tpl" </dev/null
PT() { P -d e2e_tpl "$@"; }
for f in "$SB/tests/mock_supabase.sql" "$SB"/migrations/*.sql "$SB/tests/helpers.sql"; do
  PT < "$f" > "$E2E/run/sql.log" 2>&1 || { echo "SQL 실패: $f"; grep -v NOTICE "$E2E/run/sql.log" | tail -20; exit 1; }
done
echo "DB 준비 끝: 소켓 $D 포트 $PORT (틀 e2e_tpl)"
