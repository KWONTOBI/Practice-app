#!/usr/bin/env bash
# 서버 SQL 테스트: 버리는 PostgreSQL 16 을 /tmp 에 잠깐 띄워 가짜 Supabase + 마이그레이션 + 테스트를 돌려요.
# 사용법: bash supabase/tests/run.sh   (리눅스 컨테이너에서. 맥에는 Postgres 가 없어서 건너뜀 → 종료 코드 2)
# 성공하면 마지막 줄에 "✅ SQL 테스트 통과" 가 나오고 종료 코드 0. 하나라도 실패하면 그 파일과 이유를 보여 주고 종료 코드 1.
# 서로 상관없는 일곱 가지(기본 sql, 오래 걸리는 sql, 동시 실행, 1.0 에서 올리기, 호스팅 흉내, 새 기본 권한, 알림 켜기)는 각자 다른 DB 에서 동시에 돌림.
# 선택: PGTEST_PORT=포트, PGTEST_EXTRA=폴더(*.sql 더 실행), PGTEST_ONLY_EXTRA=1(기본 테스트 건너뜀), PGTEST_PERF=1(성능 확인), PGTEST_SHOW_CHECK=1(점검표 결과 보기)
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
as_pg "$BIN/initdb" -N -A trust -U postgres -E UTF8 --locale=C.UTF-8 -D "$D/data" >/dev/null
as_pg "$BIN/pg_ctl" -D "$D/data" -l "$D/server.log" -w \
  -o "-k $D -p $PORT -c listen_addresses='' -c max_connections=200 -c fsync=off -c synchronous_commit=off -c full_page_writes=off" \
  start >/dev/null   # 버리는 서버라 디스크에 안전하게 쓰는 일은 끔 (빠름)

# SQL 은 전부 표준입력으로 (postgres 사용자가 저장소 파일을 읽을 필요 없음)
# run_sql 파일 [DB] [사용자]  (안 적으면 postgres DB, postgres 사용자). 결과는 $D/$PART.out·err (동시에 도는 것끼리 안 섞이게)
PART=base
run_sql() {
  local file="$1" db="${2:-postgres}" user="${3:-postgres}"
  if ! as_pg env PGOPTIONS="-c client_min_messages=warning" \
      "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U "$user" -d "$db" \
      < "$file" > "$D/$PART.out" 2> "$D/$PART.err"; then
    echo "❌ 실패: $file"
    cat "$D/$PART.err"
    exit 1
  fi
  if grep -q -E 'WARNING|ERROR' "$D/$PART.err"; then
    echo "⚠️  $file 경고:"
    cat "$D/$PART.err"
  fi
}
# 지금까지 만든 postgres DB 를 그대로 복사 (아무도 postgres DB 를 쓰고 있지 않을 때만 됨)
copy_db() {
  as_pg "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres -d template1 \
    -c "create database $1 template postgres"
}

echo "▶ 가짜 Supabase"
run_sql "$HERE/mock_supabase.sql"

echo "▶ 마이그레이션 (처음)"
for f in "$MIG"/*.sql; do run_sql "$f"; done

echo "▶ 마이그레이션 (한 번 더: 여러 번 실행해도 안전한지)"
# 2026-12-26 전에 만든 서버처럼 신고 종류 규칙을 옛 것으로 돌려 놓음 → 다시 실행하면 'avatar' 가 들어가야 함 (17_avatars 가 확인)
cat > "$D/old_reports.sql" <<'SQL'
alter table public.reports drop constraint reports_kind_check;
alter table public.reports add constraint reports_kind_check check (kind in ('post', 'user'));
SQL
run_sql "$D/old_reports.sql"
for f in "$MIG"/*.sql; do run_sql "$f"; done

echo "▶ 000 만 한 번 더 (000 을 다시 실행해도 1.1 보안이 유지되는지)"
run_sql "$MIG/20261220000000_profiles.sql"

echo "▶ 테스트 도우미"
run_sql "$HERE/helpers.sql"

# 기본 sql 파일들 (postgres DB 에서 이름 순서로)
part_sql() {
  # 운영자가 파일 하나만 다시 실행해도 앱이 쓰는 서버 함수의 실행 권한이 그대로인지 (01_catalog 가 허용 목록을 정확히 검사)
  echo "▶ 100 만 한 번 더 → 권한 확인 (01_catalog)"
  run_sql "$MIG/20261222000100_sharing_base.sql"
  run_sql "$HERE/sql/01_catalog.sql"
  echo "▶ 200 만 한 번 더 → 권한 확인 (01_catalog)"
  run_sql "$MIG/20261222000200_sharing_social.sql"
  run_sql "$HERE/sql/01_catalog.sql"

  for f in "$HERE"/sql/[0-9][0-9]_*.sql; do
    [ -e "$f" ] || continue
    case " $SLOW " in *" $(basename "$f") "*) continue ;; esac
    echo "▶ $(basename "$f")"
    run_sql "$f"
  done
}

# 오래 걸리는 sql 파일들 (복사한 DB 에서 따로)
SLOW="15_review_fixes_c.sql"
part_slow() {
  for f in $SLOW; do
    echo "▶ $f"
    run_sql "$HERE/sql/$f" pp_slow
  done
}

# 동시 실행 (pp_base 를 복사해 pp_conc 를 만들어 씀)
part_conc() {
  echo "▶ 동시 실행 (concurrency.sh)"
  PGTEST_TEMPLATE=pp_base bash "$HERE/concurrency.sh" "$D"
}

# 1.0 서버에서 올리기: 000 을 다시 실행하지 않고 그 뒤 파일들(100·200·300·금칙어)만 실행해도 1.1 보안이 맞는지
#   별도 DB(pp_old)에 가짜 Supabase → 1.0 때의 000(fixtures/profiles_1.0.sql) → 1.0 회원 2명 → 000 뒤의 파일들
part_upgrade() {
  echo "▶ 1.0 서버에서 올리기 (000 다시 실행 안 함)"
  OLD=pp_old
  as_pg "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres -d template1 -c "create database $OLD template template0"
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
  for f in "$MIG"/2026122[2-9]*.sql; do run_sql "$f" "$OLD"; done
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
}

# 호스팅 흉내: 슈퍼유저가 아닌 사용자(pp_dash)로 마이그레이션을 두 번 실행하고, 그 사용자가 주인인 서버 함수들이 맞게 도는지
part_hosted() {
  echo "▶ 호스팅 흉내 (마이그레이션을 슈퍼유저가 아닌 사용자로 실행)"
  as_pg "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres -d template1 -c "create database pp_hosted template template0"
  run_sql "$HERE/mock_supabase.sql" pp_hosted
  run_sql "$HERE/fixtures/hosted.sql" pp_hosted
  # 새 프로젝트의 '자동 자물쇠(automatic RLS)' 장치 흉내: 주인이 우리가 아닌 이벤트 트리거가 있어도 마이그레이션·점검표가 되는지
  cat > "$D/auto_rls.sql" <<'SQL'
create function public.rls_auto_enable() returns event_trigger
language plpgsql security definer set search_path = pg_catalog, pg_temp as $$
declare cmd record;
begin
  for cmd in select * from pg_event_trigger_ddl_commands()
             where command_tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO') and object_type in ('table', 'partitioned table') loop
    if cmd.schema_name = 'public' then
      execute format('alter table if exists %s enable row level security', cmd.object_identity);
    end if;
  end loop;
end $$;
create event trigger ensure_rls on ddl_command_end when tag in ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
  execute function public.rls_auto_enable();
SQL
  run_sql "$D/auto_rls.sql" pp_hosted
  for f in "$MIG"/*.sql "$MIG"/*.sql; do run_sql "$f" pp_hosted pp_dash; done
  run_sql "$HERE/../check.sql" pp_hosted pp_dash     # 점검표도 같은 사용자로 (대시보드에서 실행하는 것과 같게)
  [ -z "${PGTEST_SHOW_CHECK:-}" ] || cat "$D/$PART.out"
  if grep '❌' "$D/$PART.out" | grep -v '매일 자동 정리\|신고 다시 알림'; then echo "❌ 점검표에 ❌ 가 있음"; exit 1; fi
  echo 'drop event trigger ensure_rls; drop function public.rls_auto_enable();' > "$D/auto_rls_off.sql"   # 아래 목록 검사는 우리 함수만 봄
  run_sql "$D/auto_rls_off.sql" pp_hosted
  run_sql "$HERE/helpers.sql" pp_hosted
  for f in 01_catalog 02_members_consent 04_posts_storage 09_reports_moderation 10_account_deletion 11_purge 16_banned_words; do
    run_sql "$HERE/sql/$f.sql" pp_hosted
  done
}

# 새 기본 권한 + 한 번에 붙여넣기: 2026-10-30 부터 Supabase 는 새 표·함수를 앱에 자동으로 열어 주지 않음
#   (https://supabase.com/changelog/45329) → 그런 서버에 SQL 5개를 한 덩어리(한 트랜잭션)로 넣어도 권한이 맞는지
#   + 점검표(check.sql)가 넣기 전에는 ❌, 넣은 뒤에는 (이 컨테이너에 없는 pg_cron 말고는) ❌ 가 없는지
part_newdef() {
  echo "▶ 새 기본 권한 + 5개를 한 번에 붙여넣기 + 점검표(check.sql)"
  local DB=pp_newdef
  as_pg "$BIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$D" -p "$PORT" -U postgres -d template1 -c "create database $DB template template0"
  run_sql "$HERE/mock_supabase.sql" "$DB"
  cat > "$D/newdef.sql" <<'SQL'
create extension if not exists pgcrypto with schema extensions;   -- 진짜 서버에는 처음부터 있음
alter default privileges for role postgres in schema public revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke usage, select, update on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated, service_role;
alter default privileges for role postgres revoke execute on functions from public;
SQL
  run_sql "$D/newdef.sql" "$DB"
  run_sql "$HERE/../check.sql" "$DB"
  grep -q '❌' "$D/$PART.out" || { echo "❌ 점검표가 빈 서버를 좋다고 함"; exit 1; }
  { echo 'begin;'; cat "$MIG"/*.sql; echo 'commit;'; } > "$D/all.sql"
  run_sql "$D/all.sql" "$DB"
  run_sql "$HERE/../check.sql" "$DB"
  if grep '❌' "$D/$PART.out" | grep -v '매일 자동 정리\|신고 다시 알림'; then echo "❌ 점검표에 ❌ 가 있음"; exit 1; fi
  echo "  ✓ 점검표: 넣기 전 ❌ 있음, 넣은 뒤 ❌ 없음 (예약 두 줄 말고)"
  # 테스트 도우미가 만드는 함수는 예전처럼 열리게 (우리 SQL 을 넣은 다음이라 결과에 영향 없음)
  echo 'alter default privileges for role postgres grant execute on functions to public;' > "$D/newdef_off.sql"
  run_sql "$D/newdef_off.sql" "$DB"
  run_sql "$HERE/helpers.sql" "$DB"
  for f in 01_catalog 02_members_consent 04_posts_storage 09_reports_moderation 10_account_deletion 11_purge 16_banned_words; do
    run_sql "$HERE/sql/$f.sql" "$DB"
  done
}

# 알림 켜기: 확장이 다 있는 서버(가짜)에서 enable-cron·enable-alerts·점검표가 차례로 맞는지. 웹훅 주소는 어디에도 안 보여야 함
part_alerts() {
  echo "▶ 자동 정리·신고 알림 켜기 (enable-cron.sql, enable-alerts.sql, check.sql)"
  local DB=pp_alerts HOOK='https://discord.com/api/webhooks/123456/AbC-d_9'
  one() { echo "$1" > "$D/alerts_one.sql"; run_sql "$D/alerts_one.sql" "$DB"; }
  want() { grep -q "$1" "$D/$PART.out" || { echo "❌ 결과에 없음: $1"; cat "$D/$PART.out"; exit 1; }; }
  run_sql "$HERE/fixtures/extensions.sql" "$DB"
  for f in cron alerts; do grep -vE '^(create extension|commit;)' "$HERE/../enable-$f.sql" > "$D/enable_$f.sql"; done
  # 신고 알림을 켜기 전: 고칠 것(❌)이 아니라 알아 둘 것(ℹ️)
  run_sql "$D/enable_cron.sql" "$DB"
  want 'pp-purge-daily'; want 'pp-remind-reports'
  run_sql "$HERE/../check.sql" "$DB"
  want 'ℹ️.*신고 알림(Discord)'; want '✅.*확인 안 한 신고 다시 알림'
  # 주소를 안 넣고 켜면 무엇을 할지 알려 줌
  run_sql "$D/enable_alerts.sql" "$DB"
  want '❌.*Vault 에 웹훅 주소가 있음'; want '❌.*시험 알림을 보냄'
  # 다른 주소를 넣은 경우
  one "insert into vault.box values ('report_webhook_url', 'https://discord.com/channels/1/2');"
  run_sql "$D/enable_alerts.sql" "$DB"
  want '✅.*Vault 에 웹훅 주소가 있음'; want '❌.*Discord 웹훅 주소 모양이 맞음'
  run_sql "$HERE/../check.sql" "$DB"
  want '❌.*신고 알림(Discord)'
  # 맞는 주소 (복사할 때 딸려 온 줄바꿈까지)
  one "update vault.box set decrypted_secret = '$HOOK' || E'\\n'; truncate net.sent;"
  run_sql "$D/enable_alerts.sql" "$DB"
  if grep -q '❌' "$D/$PART.out"; then cat "$D/$PART.out"; exit 1; fi
  if grep -q '123456\|AbC-d_9' "$D/$PART.out"; then echo "❌ 결과에 웹훅 주소가 보임"; exit 1; fi
  one "select 'sent=' || count(*) || ' ' || bool_and(url = '$HOOK') from net.sent where body->>'content' like '%시험 알림%';"
  want 'sent=1 true'
  # Discord 가 받았을 때 / 웹훅이 지워졌을 때
  one "insert into net._http_response (id, status_code, timed_out) values (1, 204, false);"
  run_sql "$HERE/../check.sql" "$DB"
  if grep '❌' "$D/$PART.out"; then echo "❌ 다 켠 서버의 점검표에 ❌ 가 있음"; exit 1; fi
  if grep -q '123456\|AbC-d_9' "$D/$PART.out"; then echo "❌ 점검표에 웹훅 주소가 보임"; exit 1; fi
  want '✅.*신고 알림(Discord)'; want '✅.*마지막 알림이 Discord 에 도착'
  one "insert into net._http_response (id, status_code, timed_out, created) values (2, 404, false, now() + interval '1 second');"
  run_sql "$HERE/../check.sql" "$DB"
  want '❌.*마지막 알림이 Discord 에 도착.*웹훅이 지워졌거나'
  # 알림이 몰려서 Discord 가 잠깐 막았을 때 (주소를 바꾸라고 하면 안 됨)
  one "insert into net._http_response (id, status_code, timed_out, created) values (3, 429, false, now() + interval '2 seconds');"
  run_sql "$HERE/../check.sql" "$DB"
  want '❌.*마지막 알림이 Discord 에 도착.*주소는 그대로 두고.*놓친 신고'
  # 처음 켤 때 알림이 서버 안에 남은 경우 (진짜 pg_net 에서 있었던 일): 켜는 파일은 켜기와 보내기를 따로 끝내야 함
  grep -A1 '^create extension' "$HERE/../enable-alerts.sql" | grep -q '^commit;' || { echo "❌ enable-alerts.sql: create extension 바로 뒤에 commit 이 없음"; exit 1; }
  one "delete from net._http_response; insert into net.http_request_queue (id) values (1);"
  run_sql "$HERE/../check.sql" "$DB"
  want '❌.*마지막 알림이 Discord 에 도착.*기다리는 중'
  echo "  ✓ 켜기 전·주소 없음·틀린 주소·맞는 주소·지워진 웹훅·잠깐 막힘·안 나간 알림"
}

if [ -z "${PGTEST_ONLY_EXTRA:-}" ]; then
  copy_db pp_base
  copy_db pp_slow
  copy_db pp_alerts
  PIDS=()
  for PART in sql slow conc upgrade hosted newdef alerts; do      # 묶음마다 출력은 $D/묶음.log 에 모았다가 차례로 보여 줌
    "part_$PART" > "$D/$PART.log" 2>&1 &
    PIDS+=("$!")
  done
  BAD=""
  i=0
  for PART in sql slow conc upgrade hosted newdef alerts; do
    wait "${PIDS[$i]}" || BAD="$BAD $PART"
    cat "$D/$PART.log"
    i=$((i + 1))
  done
  if [ -n "$BAD" ]; then
    echo "❌ SQL 테스트 실패:$BAD"
    exit 1
  fi
  PART=base
fi

# 성능 확인 (선택): PGTEST_PERF=1 → perf/*.sql (글 3만 개 피드 시간). 오래 걸려서 기본 실행에는 없음
if [ -n "${PGTEST_PERF:-}" ]; then
  for f in "$HERE"/perf/*.sql; do
    [ -e "$f" ] || continue
    echo "▶ (성능) $(basename "$f")"
    run_sql "$f"
    cat "$D/$PART.out"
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
