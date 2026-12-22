#!/usr/bin/env bash
# 서버 SQL 테스트: 버리는 PostgreSQL 16 을 /tmp 에 잠깐 띄워 가짜 Supabase + 마이그레이션 + 테스트를 돌려요.
# 사용법: bash supabase/tests/run.sh   (리눅스 컨테이너에서. 맥에는 Postgres 가 없어서 건너뜀 → 종료 코드 2)
# 성공하면 마지막 줄에 "✅ SQL 테스트 통과" 가 나오고 종료 코드 0.
# 선택: PGTEST_PORT=포트, PGTEST_EXTRA=폴더(*.sql 더 실행), PGTEST_ONLY_EXTRA=1(기본 테스트 건너뜀), PGTEST_PERF=1(성능 확인)
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MIG="$(cd "$HERE/../migrations" && pwd)"
PORT="${PGTEST_PORT:-54329}"   # 여러 개를 동시에 돌릴 때 PGTEST_PORT 로 바꿈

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
# run_sql 파일 [DB]  (DB 를 안 적으면 postgres)
run_sql() {
  local file="$1" db="${2:-postgres}"
  if ! as_pg env PGOPTIONS="-c client_min_messages=warning" \
      "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres -d "$db" \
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

if [ -z "${PGTEST_ONLY_EXTRA:-}" ]; then
  # 운영자가 파일 하나만 다시 실행해도 앱이 쓰는 서버 함수의 실행 권한이 그대로인지 (01_catalog 가 허용 목록을 정확히 검사)
  echo "▶ 100 만 한 번 더 → 권한 확인 (01_catalog)"
  run_sql "$MIG/20261222000100_sharing_base.sql"
  run_sql "$HERE/sql/01_catalog.sql"
  echo "▶ 200 만 한 번 더 → 권한 확인 (01_catalog)"
  run_sql "$MIG/20261222000200_sharing_social.sql"
  run_sql "$HERE/sql/01_catalog.sql"

  for f in "$HERE"/sql/[0-9][0-9]_*.sql; do
    [ -e "$f" ] || continue
    echo "▶ $(basename "$f")"
    run_sql "$f"
  done

  echo "▶ 동시 실행 (concurrency.sh)"
  bash "$HERE/concurrency.sh" "$D"

  # 1.0 서버에서 올리기: 000 을 다시 실행하지 않고 100·200·300 만 실행해도 1.1 보안이 맞는지
  #   별도 DB(pp_old)에 가짜 Supabase → 1.0 때의 000(fixtures/profiles_1.0.sql) → 1.0 회원 2명 → 100·200·300
  echo "▶ 1.0 서버에서 올리기 (000 다시 실행 안 함)"
  OLD=pp_old
  as_pg env PGOPTIONS="-c client_min_messages=warning" "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" \
    -U postgres -d postgres -c "drop database if exists $OLD" -c "create database $OLD" >/dev/null
  run_sql "$HERE/mock_supabase.sql" "$OLD"
  run_sql "$HERE/fixtures/profiles_1.0.sql" "$OLD"
  cat > "$D/old_seed.sql" <<'SQL'
-- 1.0 회원 2명 (1.0 에는 가입 확인 트리거가 없어서 바로 넣음)
insert into auth.users (id, email) values (md5('old_a')::uuid, 'old_a@example.com'), (md5('old_b')::uuid, 'old_b@example.com');
insert into public.profiles (id, nickname, instrument) values (md5('old_a')::uuid, 'old_a', '드럼'), (md5('old_b')::uuid, 'old_b', '피아노');
-- (대조) 1.0 정책에서는 남의 프로필도 보임
begin;
select set_config('request.jwt.claims', json_build_object('sub', md5('old_a')::uuid, 'role', 'authenticated')::text, true);
set local role authenticated;
do $$ begin
  if (select count(*) from public.profiles) <> 2 then raise exception 'FAIL: 1.0 고정 파일이 1.0 정책이 아님'; end if;
end $$;
rollback;
SQL
  run_sql "$D/old_seed.sql" "$OLD"
  for f in "$MIG"/202612220001*.sql "$MIG"/202612220002*.sql "$MIG"/202612220003*.sql; do run_sql "$f" "$OLD"; done
  run_sql "$HERE/helpers.sql" "$OLD"
  run_sql "$HERE/sql/03_profiles.sql" "$OLD"
  # 12_rerun: 1.0 의 000 은 탈퇴 에러 글자가 'not signed in' 이라 그 한 줄만 빼고 실행 (000 은 다시 실행하라고 안내함)
  grep -v "'not_signed_in'" "$HERE/sql/12_rerun.sql" > "$D/12_rerun_old.sql"
  run_sql "$D/12_rerun_old.sql" "$OLD"
  cat > "$D/old_check.sql" <<'SQL'
begin;
select test.login('old_a');
select test.eq((select count(*)::int from public.profiles), 1, '1.0 회원도 올린 뒤에는 내 프로필만 보임');
select test.login('old_b');
select test.eq((select nickname from public.profiles), 'old_b', '1.0 회원 b 도 내 것만');
rollback;
SQL
  run_sql "$D/old_check.sql" "$OLD"
  as_pg "$BIN/psql" -X -q -h "$D" -p "$PORT" -U postgres -d postgres -c "drop database $OLD" >/dev/null
fi

# 성능 확인 (선택): PGTEST_PERF=1 → perf/*.sql (글 3만 개 피드 시간). 오래 걸려서 기본 실행에는 없음
if [ -n "${PGTEST_PERF:-}" ]; then
  for f in "$HERE"/perf/*.sql; do
    [ -e "$f" ] || continue
    echo "▶ (성능) $(basename "$f")"
    run_sql "$f"
    cat "$D/last.out"
  done
fi

# 검토·공격 테스트용: PGTEST_EXTRA=폴더 → 그 폴더의 *.sql 을 이름 순서로 더 실행 (PGTEST_ONLY_EXTRA=1 이면 기본 테스트는 건너뜀)
if [ -n "${PGTEST_EXTRA:-}" ]; then
  for f in "$PGTEST_EXTRA"/*.sql; do
    [ -e "$f" ] || continue
    echo "▶ (추가) $(basename "$f")"
    run_sql "$f"
  done
fi

echo "✅ SQL 테스트 통과"
