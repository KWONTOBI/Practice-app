#!/usr/bin/env bash
# 동시 실행 테스트: 두(세) 사람이 같은 순간에 서버 함수를 부를 때 규칙이 지켜지고 교착(deadlock)이 없는지
# run.sh 가 부름: bash concurrency.sh "$D"   ($D = 띄워 둔 Postgres 의 소켓 폴더, 포트 54329)
# 방법: 버리는 DB(pp_conc)에 고정 데이터를 커밋해 두고, 경우마다 psql 을 백그라운드로 여러 개 실행.
#       첫 번째 세션은 begin; …; 로 잠금을 잡은 채 멈춰 있고(test.conc_hold), 뒤 세션들이 '잠금을 기다리거나 끝난' 것을
#       확인한 다음에 첫 세션을 놓아줌 → 정해진 시간을 쉬지 않아서 빠르고, 느린 컴퓨터에서도 순서가 늘 같음.
#       결과(규칙이 지켜졌는지)와 교착(40P01)이 없는지 확인. 실패하면 한국어 메시지 + 종료 코드 1.
#       서로 다른 사람·글만 쓰는 경우들을 다섯 묶음으로 나눠 동시에 실행 (묶음 안에서는 차례로)
# 선택: PGTEST_TEMPLATE=복사할 DB (기본 postgres. 그 DB 를 다른 곳에서 쓰고 있으면 복사가 안 됨)
set -euo pipefail

D="${1:?소켓 폴더(\$D)를 넘겨 주세요}"
PORT="${PGTEST_PORT:-54329}"   # 여러 개를 동시에 돌릴 때 PGTEST_PORT 로 바꿈
BIN=/usr/lib/postgresql/16/bin
if [ ! -x "$BIN/psql" ]; then
  BIN="$(pg_config --bindir)"
fi
AS=()
if [ "$(id -u)" = 0 ]; then
  AS=(runuser -u postgres --)
fi
as_pg() { ${AS[@]+"${AS[@]}"} "$@"; }
cd "$D"

DB=pp_conc
psql_db() { as_pg env PGOPTIONS="-c client_min_messages=warning" "$BIN/psql" -X -q -h "$D" -p "$PORT" -U postgres "$@"; }
q() { psql_db -d "$DB" -At -v ON_ERROR_STOP=1 -c "$1"; }
CASE=""   # 지금 하는 경우 이름 (실패했을 때 그 세션들의 출력을 보여 줌)
fail() {
  echo "❌ 동시 실행 실패: $1"
  for f in "$D"/conc_"$CASE"_*.out; do [ -e "$f" ] && { echo "--- $(basename "$f")"; cat "$f"; }; done
  exit 1
}
expect() {   # expect "SQL" "기대값" "설명"
  local got
  got="$(q "$1" 2>&1)" || fail "$3: 확인 쿼리 실패 ($got)"
  [ "$got" = "$2" ] || fail "$3 (got '$got', want '$2')"
  echo "  ✓ $3"
}

# conc 이름 SQL1 SQL2 [SQL3]: 세션 1 이 SQL1 을 실행해 잠금을 잡고 멈춰 있는 동안 나머지 세션을 하나씩 시작.
#   앞 세션이 잠금을 기다리거나 끝난 것(conc_wait)을 본 뒤에 다음 세션을 시작하고, 마지막에 세션 1 을 놓아줌
conc() {
  local name="$1"; shift
  local i=0 pids=() body p
  CASE="$name"
  for body in "$@"; do
    i=$((i + 1))
    {
      echo '\set VERBOSITY verbose'
      echo "$IDS_SET"
      echo 'begin;'
      echo "$body"
      if [ "$i" = 1 ]; then echo "select test.conc_hold('$name');"; fi
      echo 'commit;'
      echo "select test.conc_finish('${name}_$i');"
    } > "$D/conc_${name}_$i.sql"
    PGAPPNAME="conc_${name}_$i" psql_db -d "$DB" -At < "$D/conc_${name}_$i.sql" > "$D/conc_${name}_$i.out" 2>&1 &
    pids+=("$!")
    q "select test.conc_wait('${name}_$i')" >/dev/null || fail "$name: 세션 $i 가 잠금을 기다리지도 끝나지도 않음"
  done
  q "insert into test.conc_go values ('$name')" >/dev/null
  for p in "${pids[@]}"; do wait "$p" || true; done
  if grep -q -E '40P01|deadlock detected' "$D"/conc_"${name}"_*.out; then
    fail "$name: 교착(deadlock) 발생"
  fi
}
# 세션 출력에 이 글자가 정확히 n 번 나와야 함
count_out() {   # count_out 이름 글자 n 설명
  local got
  got="$(cat "$D"/conc_"$1"_*.out | grep -c -x -F "$2" || true)"
  [ "$got" = "$3" ] || fail "$4 (출력 '$2' 가 $got 번, 기대 $3 번)"
}
# 세션 출력에 이 글자(정규식)가 없어야 함
no_out() {   # no_out 이름 정규식 설명
  if grep -q -E "$2" "$D"/conc_"$1"_*.out; then fail "$3"; fi
  echo "  ✓ $3"
}

# ① 버리는 DB: 지금까지 만든 postgres DB(가짜 Supabase + 마이그레이션 + 도우미)를 그대로 복사
psql_db -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB template ${PGTEST_TEMPLATE:-postgres}" >/dev/null

# ② 고정 데이터 (커밋)
psql_db -d "$DB" -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
select test.admin();
create table test.ids (name text primary key, id uuid not null);
grant select on test.ids to authenticated;
select test.member(n) from unnest(array['ca', 'cb', 'cc', 'cd', 'ce', 'fa1', 'fb1', 'r1', 'r2', 'r3', 'rp', 'jo', 'j1', 'j2',
                                        'gp', 'ba', 'bb', 'ba2', 'bb2', 'to1', 'tm1', 'tm2', 'to2', 'tm3', 'tm4']) n;
-- (a) ca·cd 는 좋아요 10개 (싫어요 예산 1). 싫어요 받을 글은 작성자가 서로 다름 (짝 잠금이 겹치지 않게)
do $$
declare
  i int;
  p uuid;
begin
  for i in 1..10 loop
    p := test.ready_post('cb');
    insert into public.reactions (post_id, user_id, post_author_id, kind) values (p, test.uid('ca'), test.uid('cb'), 'like');
    insert into public.reactions (post_id, user_id, post_author_id, kind) values (p, test.uid('cd'), test.uid('cb'), 'like');
  end loop;
end
$$;
insert into test.ids values ('cc1', test.ready_post('cc')), ('cc2', test.ready_post('ce'));
-- (c) 신고받을 글
insert into test.ids values ('rp', test.ready_post('rp'));
-- (d) 49명 팀 (jo + 48명)
select test.member('cf' || n) from generate_series(1, 48) n;
insert into test.ids values ('tj', test.team('jo', array(select 'cf' || n from generate_series(1, 48) n)));
-- (f) 차단 + 좋아요
insert into test.ids values ('ba_post', test.ready_post('ba')), ('ba2_post', test.ready_post('ba2'));
-- (g) 팀장 나가기 + 가장 오래된 팀원 나가기
insert into test.ids values ('tg1', test.team('to1', array['tm1', 'tm2'])), ('tg2', test.team('to2', array['tm3', 'tm4']));
-- (h)~(m) 탈퇴와 겹치는 경우들
select test.member(n) from unnest(array['c1a', 'c1m', 'c1j', 'c1r', 'c2o', 'c2m', 'c2j', 'c4o', 'c4m', 'c4x',
                                        'c5o', 'c5m', 'c5x', 'c8o', 'c8m']) n;
insert into test.ids values ('c1t', test.team('c1a', array['c1m'])), ('c1p', test.ready_post('c1a')),
                            ('c2t', test.team('c2o', array['c2m'])),
                            ('c4t', test.team('c4o', array['c4m', 'c4x'])), ('c5t', test.team('c5o', array['c5m', 'c5x'])),
                            ('c8t', test.team('c8o', array['c8m']));
-- (n) 녹음 바꾸기: 옛 글 + 파일까지 올린 바꾸기 초안 (finish_post 만 남음)
select test.member(n) from unnest(array['rpa', 'rpl', 'rpr', 'rqa', 'rql']) n;
insert into test.ids values ('rp_old', test.ready_post('rpa')), ('rq_old', test.ready_post('rqa'));
insert into test.ids select 'rp_new', test.replace_draft(id) from test.ids where name = 'rp_old';
insert into test.ids select 'rq_new', test.replace_draft(id) from test.ids where name = 'rq_old';
-- (o)(p) 글 지우기·탈퇴와 겹치는 좋아요·신고·차단
select test.member(n) from unnest(array['oa', 'ol', 'or', 'pa', 'pl', 'pr', 'pu', 'pv']) n;
insert into test.ids values ('o_post', test.ready_post('oa')), ('p_post', test.ready_post('pa'));
-- (q) 보호자도 가입하는 중에 아이가 그 보호자의 토큰으로 가입
select test.user(n) from unnest(array['qg', 'qk']) n;
update auth.users set raw_user_meta_data = '{"guardian_only": true}' where id = test.uid('qg');
begin;
select test.login('qg');
select set_config('test.qtok', public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1'), false);
commit;
create table test.qtok as select current_setting('test.qtok') as tok;
grant select on test.qtok to authenticated;
-- (r) 신고로 이어진 두 사람 (sb 의 파일 줄을 잠가서 탈퇴 도중에 멈추게 함)
-- (s) 친구 요청·수락, 팀 글이 상대 탈퇴·팀 삭제와 겹침
-- (t) 같은 사람이 아이 한 명의 글 두 개를 아이 안전으로 동시에 신고
select test.member(n) from unnest(array['sa', 'sb', 'sc', 'sd', 'se', 'sf', 'sg', 'sh', 'si', 'tr']) n;
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('sa'), test.uid('sb'), 'abuse');
insert into storage.objects (bucket_id, name, owner, owner_id)
values ('recordings', test.uid('sb') || '/x.m4a', test.uid('sb'), test.uid('sb')::text);
insert into public.friend_requests (from_id, to_id) values (test.uid('se'), test.uid('sf'));
insert into test.ids values ('st', test.team('sg', array['sh', 'si'])), ('si_post', test.ready_post('si'));
select test.member('tk', current_date + 300);
select test.befriend('tk', 'tr');
insert into test.ids values ('tk1', test.ready_post('tk', 'friends')), ('tk2', test.ready_post('tk', 'friends'));
-- (l) 8일 전에 로그인만 한 계정 (매일 정리 대상)
select test.user(n) from unnest(array['c6u', 'c6v']) n;
update auth.users set created_at = now() - interval '8 days' where id = test.uid('c6u');
create function test.purge_pause() returns trigger language plpgsql security definer as $$
begin
  if current_setting('application_name') = 'conc_l2_2' then
    perform pg_advisory_xact_lock(hashtextextended('purge_pause', 0));
  end if;
  return null;
end $$;
create trigger purge_pause before delete on auth.users for each statement execute function test.purge_pause();

-- 세션 순서 맞추기
create table test.conc_go (name text primary key);         -- 여기 적히면 세션 1 이 commit
create table test.conc_done (session text primary key);    -- 다 끝난 세션
-- 세션 1: 놓아줄 때까지 트랜잭션을 연 채로 기다림 (최대 30초)
create function test.conc_hold(p_name text) returns void language plpgsql volatile security definer as $$
begin
  for i in 1..3000 loop
    exit when exists (select 1 from test.conc_go g where g.name = p_name);
    perform pg_sleep(0.01);
  end loop;
end $$;
create function test.conc_finish(p_session text) returns void language sql volatile security definer as $$
  insert into test.conc_done values (p_session);
$$;
-- 그 세션이 끝났거나, 멈춰 있거나(conc_hold), 잠금을 기다릴 때까지 기다림 (최대 20초).
--   잠깐 스치는 잠금과 헷갈리지 않게 0.01초 간격으로 5번 이어서 잠금을 기다려야 인정
create function test.conc_wait(p_session text) returns void language plpgsql volatile security definer as $$
declare
  a record;
  waits int := 0;
begin
  for i in 1..2000 loop
    if exists (select 1 from test.conc_done d where d.session = p_session) then return; end if;
    perform pg_stat_clear_snapshot();
    select s.wait_event_type, s.query into a from pg_stat_activity s
    where s.datname = current_database() and s.application_name = 'conc_' || p_session and s.state = 'active';
    if a.query like 'select test.conc\_hold(%' then return; end if;
    waits := case when a.wait_event_type = 'Lock' then waits + 1 else 0 end;
    if waits >= 5 then return; end if;
    perform pg_sleep(0.01);
  end loop;
  raise exception 'conc_wait 시간 초과: %', p_session;
end $$;
SQL
# 고정 데이터 id 를 psql 변수로 (:'id_cc1' 처럼 씀)
IDS_SET="$(q "select string_agg(format('\\set id_%s %s', name, id), E'\\n' order by name) from test.ids")"
JOIN_CODE="$(q "select invite_code from public.teams where id = (select id from test.ids where name = 'tj')")"
C1_CODE="$(q "select invite_code from public.teams where id = (select id from test.ids where name = 'c1t')")"
C2_CODE="$(q "select invite_code from public.teams where id = (select id from test.ids where name = 'c2t')")"

NOT_FOUND="ERROR:  P0001: not_found"

# ③ 경우들. 묶음끼리는 같은 사람·글을 쓰지 않음 (새 경우도 자기만의 사람·글을 쓸 것)
group_1() {
  echo "  (a) 싫어요 예산 1인데 두 번 동시"
  conc a "select test.login('ca'); select public.set_reaction(:'id_cc1', 'dislike') ->> 'my_reaction';" \
         "select test.login('ca'); select public.set_reaction(:'id_cc2', 'dislike') ->> 'my_reaction';"
  expect "select count(*) from public.reactions where user_id = test.uid('ca') and kind = 'dislike'" 1 "싫어요는 정확히 1개 (서버 함수)"
  count_out a dislike 1 "한 세션만 성공"
  conc a2 "insert into public.reactions (post_id, user_id, post_author_id, kind) values (:'id_cc1', test.uid('cd'), test.uid('cc'), 'dislike');" \
          "insert into public.reactions (post_id, user_id, post_author_id, kind) values (:'id_cc2', test.uid('cd'), test.uid('ce'), 'dislike');"
  expect "select count(*) from public.reactions where user_id = test.uid('cd') and kind = 'dislike'" 1 "싫어요는 정확히 1개 (관리자 직접 insert 두 개)"

  echo "  (b) A→B, B→A 요청 동시"
  conc b "select test.login('fa1'); select public.send_friend_request('fb1');" \
         "select test.login('fb1'); select public.send_friend_request('fa1');"
  expect "select count(*) from public.friendships where test.uid('fa1') in (user_a, user_b) and test.uid('fb1') in (user_a, user_b)" 1 "친구 1줄"
  expect "select count(*) from public.friend_requests where test.uid('fa1') in (from_id, to_id)" 0 "요청 0줄"
  count_out b sent 1 "한쪽은 sent"
  count_out b accepted 1 "다른 쪽은 accepted"

  echo "  (c) 신고자 3명 동시"
  conc c "select test.login('r1'); select public.report_post(:'id_rp', 'spam');" \
         "select test.login('r2'); select public.report_post(:'id_rp', 'spam');" \
         "select test.login('r3'); select public.report_post(:'id_rp', 'abuse');"
  expect "select count(*) from public.reports where post_id = (select id from test.ids where name = 'rp')" 3 "신고 3줄"
  expect "select hidden_reason from public.posts where id = (select id from test.ids where name = 'rp') and hidden_at is not null" reports "숨김"
}

group_2() {
  echo "  (d) 49명 팀에 두 명 동시 가입"
  conc d "select test.login('j1'); select public.join_team('$JOIN_CODE') ->> 'status';" \
         "select test.login('j2'); select public.join_team('$JOIN_CODE') ->> 'status';"
  expect "select count(*) from public.team_members where team_id = (select id from test.ids where name = 'tj')" 50 "정확히 50명"
  count_out d joined 1 "한 명 joined"
  count_out d full 1 "한 명 full"

  echo "  (e) 같은 client_goal_id 로 create_post 두 번 동시"
  conc e "select test.login('gp'); select post_id from public.create_post('same-goal', '첫 제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10);" \
         "select test.login('gp'); select post_id from public.create_post('same-goal', '둘째 제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10);"
  expect "select count(*) from public.posts where author_id = test.uid('gp') and client_goal_id = 'same-goal'" 1 "1줄"
  expect "select title from public.posts where author_id = test.uid('gp') and client_goal_id = 'same-goal'" "둘째 제목" "나중 값으로 바뀜"
  E_IDS="$(grep -h -E '^[0-9a-f-]{36}$' "$D"/conc_e_*.out || true)"
  [ "$(echo "$E_IDS" | grep -c .)" = 2 ] && [ "$(echo "$E_IDS" | sort -u | wc -l)" = 1 ] || fail "(e) 두 세션 모두 성공하고 같은 id 를 받아야 함"
  echo "  ✓ 두 세션이 같은 글 id"

  echo "  (f) 차단 + 좋아요 동시 (두 순서)"
  conc f1 "select test.login('ba'); select public.block_user(test.uid('bb'));" \
          "select test.login('bb'); select public.set_reaction(:'id_ba_post', 'like');"
  expect "select count(*) from public.reactions where test.uid('ba') in (user_id, post_author_id) and test.uid('bb') in (user_id, post_author_id)" 0 "차단 먼저: 반응 0"
  conc f2 "select test.login('bb2'); select public.set_reaction(:'id_ba2_post', 'like');" \
          "select test.login('ba2'); select public.block_user(test.uid('bb2'));"
  # 차단은 차단한 사람이 남긴 반응만 지움 → 차단당한 사람이 먼저 남긴 좋아요는 남음 (누가 눌렀는지 알아내지 못하게)
  expect "select count(*) from public.reactions where user_id = test.uid('bb2') and post_author_id = test.uid('ba2')" 1 "좋아요 먼저: 차단당한 사람의 좋아요는 남음"
  expect "select count(*) from public.reactions where user_id = test.uid('ba2') and post_author_id = test.uid('bb2')" 0 "차단한 사람의 반응 0"
  expect "select count(*) from public.blocks where blocker_id in (test.uid('ba'), test.uid('ba2'))" 2 "차단 2줄"

  echo "  (g) 팀장 나가기 + 가장 오래된 팀원 나가기 동시 (두 순서)"
  conc g1 "select test.login('to1'); select public.leave_team(:'id_tg1');" \
          "select test.login('tm1'); select public.leave_team(:'id_tg1');"
  conc g2 "select test.login('tm3'); select public.leave_team(:'id_tg2');" \
          "select test.login('to2'); select public.leave_team(:'id_tg2');"
  for t in tg1 tg2; do
    expect "select coalesce((select (exists (select 1 from public.team_members m where m.team_id = x.id and m.user_id = x.owner_id))::text
                             from public.teams x where x.id = (select id from test.ids where name = '$t')), 'deleted')" true "$t: 팀장이 지금 팀원"
  done
  expect "select string_agg(t.owner_id::text, ',' order by t.owner_id) from public.teams t where t.id in (select id from test.ids where name in ('tg1', 'tg2'))" \
         "$(q "select string_agg(x::text, ',' order by x) from unnest(array[test.uid('tm2'), test.uid('tm4')]) x")" "남은 한 명이 팀장"
}

# 탈퇴(delete_my_account)와 매일 정리(purge_all)는 한 번에 하나씩만 돌게 서버가 잠금 → 이 묶음에만 모아서 다른 묶음을 멈추게 하지 않음
group_3() {
  echo "  (h) 팀 가입 + 글쓴이 탈퇴 + 그 글 신고 동시 (신고가 글쓴이 계정 줄을 글 줄보다 먼저 잠금)"
  conc h "select test.login('c1j'); select public.join_team('$C1_CODE') ->> 'status';" \
         "select test.login('c1a'); select public.delete_my_account();" \
         "select test.login('c1r'); select public.report_post(:'id_c1p', 'spam');"
  expect "select count(*) from auth.users where id = test.uid('c1a')" 0 "글쓴이 탈퇴됨"

  echo "  (i) 팀 가입 + 내 탈퇴 + 내 다른 기기의 글쓰기 동시 (쓰기 게이트가 계정 줄을 먼저 잠금)"
  conc i "select test.login('c2j'); select public.join_team('$C2_CODE') ->> 'status';" \
         "select test.login('c2o'); select public.delete_my_account();" \
         "select test.login('c2o'); select post_id from public.create_post('c2goal', '연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10);"
  expect "select count(*) from auth.users where id = test.uid('c2o')" 0 "탈퇴됨"
  expect "select count(*) from public.posts where author_id = test.uid('c2o')" 0 "탈퇴한 사람 글 없음"

  echo "  (j) 다음 팀장이 될 팀원 탈퇴 + 팀장 나가기 동시"
  conc j "select test.login('c4m'); select public.delete_my_account();" \
         "select test.login('c4o'); select public.leave_team(:'id_c4t'); select 'left_ok';"
  no_out j '23503|foreign key' "팀장 나가기가 FK 에러 없이 끝남"
  count_out j left_ok 1 "팀장 나가기 성공"
  expect "select owner_id = test.uid('c4x') from public.teams where id = (select id from test.ids where name = 'c4t')" t "그다음 팀원이 팀장"

  echo "  (k) 다음 팀장이 될 팀원 탈퇴 + 팀장 탈퇴 동시"
  conc k "select test.login('c5m'); select public.delete_my_account();" \
         "select test.login('c5o'); select public.delete_my_account(); select 'deleted_ok';"
  no_out k '23503|foreign key' "팀장 탈퇴가 FK 에러 없이 끝남"
  count_out k deleted_ok 1 "팀장 탈퇴 성공"
  expect "select owner_id = test.uid('c5x') from public.teams where id = (select id from test.ids where name = 'c5t')" t "남은 팀원이 팀장"

  echo "  (p) 탈퇴 + 그 사람 글에 좋아요·신고, 그 사람 신고·차단 동시"
  conc p "select test.login('pa'); select public.delete_my_account();" \
         "select test.login('pl'); select public.set_reaction(:'id_p_post', 'like') ->> 'my_reaction';" \
         "select test.login('pr'); select public.report_post(:'id_p_post', 'spam');" \
         "select test.login('pu'); select public.report_user(test.uid('pa'), 'spam');" \
         "select test.login('pv'); select public.block_user(test.uid('pa'));"
  no_out p '23503|foreign key' "외래 키 오류가 그대로 나가지 않음"
  count_out p "$NOT_FOUND" 4 "네 가지 모두 not_found"
  expect "select count(*) from auth.users where id = test.uid('pa')" 0 "탈퇴됨"

  echo "  (r) 신고로 이어진 두 사람이 동시에 탈퇴"
  conc r "select 1 from storage.objects where owner = test.uid('sb') for update;" \
         "select test.login('sb'); select public.delete_my_account(); select 'deleted_ok';" \
         "select test.login('sa'); select public.delete_my_account(); select 'deleted_ok';"
  count_out r deleted_ok 2 "두 사람 모두 탈퇴 성공"
  expect "select count(*) from auth.users where id in (test.uid('sa'), test.uid('sb'))" 0 "교착 없이 둘 다 탈퇴됨"

  echo "  (s) 친구 요청·수락 + 상대 탈퇴 동시"
  conc s1 "select test.login('sd'); select public.delete_my_account();" \
          "select test.login('sc'); select public.send_friend_request('sd');"
  no_out s1 '23503|foreign key' "친구 요청: 외래 키 오류가 그대로 나가지 않음"
  count_out s1 not_found 1 "친구 요청은 not_found 를 돌려줌"
  conc s2 "select test.login('se'); select public.delete_my_account();" \
          "select test.login('sf'); select public.respond_friend_request(test.uid('se'), true);"
  no_out s2 '23503|foreign key' "친구 수락: 외래 키 오류가 그대로 나가지 않음"
  count_out s2 "$NOT_FOUND" 1 "친구 수락은 not_found"

  echo "  (l) 막 가입 중인 오래된 계정 + 매일 정리 동시 (정리는 잡혀 있는 계정을 건너뜀)"
  conc l "select test.login('c6u'); select public.register_member('1.1'); select 'registered';" \
         "select test.admin(); select private.purge_all();"
  count_out l registered 1 "가입 성공"
  expect "select count(*) from private.member_status where user_id = test.uid('c6u')" 1 "가입한 계정은 남음"
  # 거꾸로: 정리가 지울 계정을 고른 바로 뒤에 그 사람이 가입 → 가입이 정리를 기다렸다가 '계정 없음'. (가입됐다고 해 놓고 계정이 지워지면 안 됨)
  #   세션 2(정리)는 계정 지우는 문장 앞의 트리거에서 멈춤 (test.purge_pause: 세션 1 이 잡은 잠금을 기다림)
  q "update auth.users set created_at = now() - interval '8 days' where id = test.uid('c6v')" >/dev/null
  conc l2 "select test.admin(); select pg_advisory_xact_lock(hashtextextended('purge_pause', 0));" \
          "select test.admin(); select private.purge_all() ->> 'users';" \
          "select test.login('c6v'); select public.register_member('1.1'); select 'registered';"
  count_out l2 registered 0 "정리가 고른 계정은 가입되지 않음"
  count_out l2 "ERROR:  P0001: not_signed_in" 1 "가입은 not_signed_in"
  expect "select count(*) from auth.users where id = test.uid('c6v')" 0 "가입했다고 답한 계정이 지워지는 일 없음"
}

group_4() {
  echo "  (m) 팀원 계정 줄이 잠깐 잠겨 있을 때 팀장 나가기 (건너뛰지 않고 기다림)"
  conc m "select test.admin(); select 1 from auth.users where id = test.uid('c8m') for update; select 'member_row_locked';" \
         "select test.login('c8o'); select public.leave_team(:'id_c8t'); select 'left_ok';"
  count_out m left_ok 1 "팀장 나가기 성공"
  expect "select owner_id = test.uid('c8m') from public.teams where id = (select id from test.ids where name = 'c8t')" t "팀이 남고 그 팀원이 팀장"

  echo "  (n) 녹음 바꾸기 끝내기(옛 글 지움) + 옛 글에 좋아요·신고 동시 (두 순서)"
  conc n1 "select test.login('rpl'); select public.set_reaction(:'id_rp_old', 'like') ->> 'my_reaction';" \
          "select test.login('rpa'); select public.finish_post(:'id_rp_new') like '%.m4a' as replaced;" \
          "select test.login('rpr'); select public.report_post(:'id_rp_old', 'spam');"
  count_out n1 t 1 "finish_post 가 옛 녹음 경로를 돌려줌"
  expect "select count(*) from public.posts p join test.ids i on i.id = p.id where i.name = 'rp_old'" 0 "좋아요 먼저: 옛 글 지워짐"
  expect "select status from public.posts p join test.ids i on i.id = p.id where i.name = 'rp_new'" ready "새 글 공개"
  expect "select count(*) from public.reactions r join test.ids i on i.id = r.post_id where i.name = 'rp_old'" 0 "옛 글 반응 없음"
  conc n2 "select test.login('rqa'); select public.finish_post(:'id_rq_new') like '%.m4a' as replaced;" \
          "select test.login('rql'); select public.set_reaction(:'id_rq_old', 'like') ->> 'my_reaction';"
  count_out n2 t 1 "끝내기 먼저: 옛 녹음 경로를 돌려줌"
  expect "select count(*) from public.posts p join test.ids i on i.id = p.id where i.name = 'rq_old'" 0 "끝내기 먼저: 옛 글 지워짐"
  expect "select count(*) from public.reactions where user_id = test.uid('rql')" 0 "지워진 글에 좋아요 안 남음"
  no_out n2 '23503|foreign key' "외래 키 오류가 그대로 나가지 않음"
  count_out n2 "$NOT_FOUND" 1 "좋아요는 not_found"

  echo "  (o) 글 지우기 + 그 글에 좋아요·신고 동시"
  conc o "select test.login('oa'); select public.delete_post(:'id_o_post');" \
         "select test.login('ol'); select public.set_reaction(:'id_o_post', 'like') ->> 'my_reaction';" \
         "select test.login('or'); select public.report_post(:'id_o_post', 'spam');"
  no_out o '23503|foreign key' "외래 키 오류가 그대로 나가지 않음"
  count_out o "$NOT_FOUND" 2 "좋아요·신고 모두 not_found"
}

group_5() {
  echo "  (q) 보호자도 가입하는 중에 아이가 그 보호자의 토큰으로 가입 (보호자가 회원이 됐으면 임시 계정 지우기에서 빠짐)"
  conc q "select test.login('qg'); select public.register_member('1.1'); select 'guardian_ok';" \
         "select set_config('test.qtok', (select tok from test.qtok), true) is not null; select test.login('qk'); select public.register_member('1.1', current_setting('test.qtok')); select 'child_ok';"
  count_out q guardian_ok 1 "보호자 가입 성공"
  count_out q child_ok 1 "아이 가입 성공"
  expect "select count(*) from private.member_status where user_id in (test.uid('qg'), test.uid('qk'))" 2 "막 가입한 보호자 계정이 지워지지 않음"

  echo "  (s) 팀에 나누기·범위 바꾸기 + 팀 삭제 동시"
  conc s3 "select test.login('sg'); select public.delete_team(:'id_st');" \
          "select test.login('sh'); select post_id from public.create_post('s3goal', '연습', '곡', '{}', '드럼', current_date, 'team', :'id_st', 'm4a', 10);" \
          "select test.login('si'); select public.update_post_audience(:'id_si_post', 'team', :'id_st');"
  no_out s3 '23503|foreign key' "팀에 나누기: 외래 키 오류가 그대로 나가지 않음"
  count_out s3 "ERROR:  P0001: not_team_member" 2 "나누기·범위 바꾸기 모두 not_team_member"
  expect "select visibility from public.posts where id = (select id from test.ids where name = 'si_post')" public "범위는 그대로"

  echo "  (t) 한 사람이 아이 한 명의 글 두 개를 '아이 안전'으로 동시에 신고"
  conc t "select test.login('tr'); select public.report_post(:'id_tk1', 'child_safety');" \
         "select test.login('tr'); select public.report_post(:'id_tk2', 'child_safety');"
  expect "select count(*) from public.reports where reporter_id = test.uid('tr')" 2 "신고 2줄"
  expect "select count(*) from public.posts where author_id = test.uid('tk') and hidden_at is not null" 1 "바로 숨겨지는 글은 하나 (7일에 한 번)"
}

GROUPS_PID=()
for g in 1 2 3 4 5; do
  "group_$g" > "$D/conc_group_$g.log" 2>&1 &
  GROUPS_PID+=("$!")
done
bad=0
for g in 1 2 3 4 5; do
  wait "${GROUPS_PID[$((g - 1))]}" || bad=1
  cat "$D/conc_group_$g.log"
done
[ "$bad" = 0 ] || exit 1

# ④ 정리
psql_db -d postgres -c "drop database $DB" >/dev/null
echo "  ✓ 교착 없음"
