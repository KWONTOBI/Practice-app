#!/usr/bin/env bash
# 서버 SQL 테스트: 버리는 PostgreSQL 16 을 /tmp 에 잠깐 띄워 가짜 Supabase + 마이그레이션 + 테스트를 돌려요.
# 사용법: bash supabase/tests/run.sh   (리눅스 컨테이너에서. 맥에는 Postgres 가 없어서 건너뜀 → 종료 코드 2)
# 성공하면 마지막 줄에 "✅ SQL 테스트 통과" 가 나오고 종료 코드 0.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIG="$(cd "$HERE/../migrations" && pwd)"
PORT=54329

# ① Postgres 프로그램 위치
BIN=/usr/lib/postgresql/16/bin
if [ ! -x "$BIN/initdb" ]; then
  if command -v pg_config >/dev/null 2>&1 && [ -x "$(pg_config --bindir)/initdb" ]; then
    BIN="$(pg_config --bindir)"
  else
    echo "⏭ Postgres 16 없음 — 리눅스 컨테이너에서 실행하세요"
    exit 2
  fi
fi

# ② 버리는 폴더 (/tmp: root 소유 700 폴더 아래에서는 postgres 사용자로 initdb 가 실패해서)
D="$(mktemp -d /tmp/pp-sqltest.XXXXXX)"
AS=()
if [ "$(id -u)" = 0 ]; then
  chown postgres "$D"
  AS=(runuser -u postgres --)
fi
as_pg() { ${AS[@]+"${AS[@]}"} "$@"; }

cleanup() {
  as_pg "$BIN/pg_ctl" -D "$D/data" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$D"
}
trap cleanup EXIT

cd "$D"   # postgres 사용자가 현재 폴더를 못 읽어도 괜찮게
as_pg "$BIN/initdb" -A trust -U postgres -E UTF8 --locale=C.UTF-8 -D "$D/data" >/dev/null
as_pg "$BIN/pg_ctl" -D "$D/data" -l "$D/server.log" -w \
  -o "-k $D -p $PORT -c listen_addresses='' -c max_connections=200" start >/dev/null

# SQL 은 전부 표준입력으로 (postgres 사용자가 저장소 파일을 읽을 필요 없음)
run_sql() {
  local file="$1"
  if ! as_pg env PGOPTIONS="-c client_min_messages=warning" \
      "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres -d postgres \
      < "$file" > "$D/last.out" 2> "$D/last.err"; then
    echo "❌ 실패: $file"
    cat "$D/last.err"
    exit 1
  fi
  if grep -q -E 'WARNING|ERROR' "$D/last.err"; then
    echo "⚠️  $file 경고:"
    cat "$D/last.err"
  fi
}

echo "▶ 가짜 Supabase"
run_sql "$HERE/mock_supabase.sql"

echo "▶ 마이그레이션 (처음)"
for f in "$MIG"/*.sql; do run_sql "$f"; done

echo "▶ 마이그레이션 (한 번 더: 여러 번 실행해도 안전한지)"
for f in "$MIG"/*.sql; do run_sql "$f"; done

echo "▶ 000 만 한 번 더 (000 을 다시 실행해도 1.1 보안이 유지되는지)"
run_sql "$MIG/20261220000000_profiles.sql"

echo "▶ 테스트 도우미"
run_sql "$HERE/helpers.sql"

for f in "$HERE"/sql/[0-9][0-9]_*.sql; do
  echo "▶ $(basename "$f")"
  run_sql "$f"
done

echo "▶ 동시 실행 (concurrency.sh)"
bash "$HERE/concurrency.sh" "$D"

echo "✅ SQL 테스트 통과"
