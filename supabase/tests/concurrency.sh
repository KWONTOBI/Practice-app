#!/usr/bin/env bash
# 동시 실행 테스트: 두(세) 사람이 같은 순간에 서버 함수를 부를 때 규칙이 지켜지고 교착(deadlock)이 없는지
# run.sh 가 부름: bash concurrency.sh "$D"   ($D = 띄워 둔 Postgres 의 소켓 폴더, 포트 54329)
# 방법: 버리는 DB(pp_conc)에 고정 데이터를 커밋해 두고, 경우마다 psql 을 백그라운드로 여러 개 실행.
#       첫 번째 세션은 begin; …; pg_sleep(2); commit; 으로 잠금을 잡고 있고, 뒤 세션은 기다렸다가 이어서 실행.
#       결과(규칙이 지켜졌는지)와 교착(40P01)이 없는지 확인. 실패하면 한국어 메시지 + 종료 코드 1.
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
fail() { echo "❌ 동시 실행 실패: $1"; for f in "$D"/conc_*.out; do echo "--- $(basename "$f")"; cat "$f"; done; exit 1; }
expect() {   # expect "SQL" "기대값" "설명"
  local got
  got="$(q "$1" 2>&1)" || fail "$3: 확인 쿼리 실패 ($got)"
  [ "$got" = "$2" ] || fail "$3 (got '$got', want '$2')"
  echo "  ✓ $3"
}

# conc 이름 SQL1 SQL2 [SQL3]: 세션 1 이 SQL1 을 실행해 잠금을 잡은 채 2초 쉬는 동안(pg_sleep 이 보이면)
#                            나머지 세션을 0.3초 간격으로 시작 → 뒤 세션은 잠금을 기다렸다가 이어서 실행
conc() {
  local name="$1"; shift
  local i=0 pids=() body n
  rm -f "$D"/conc_*.out
  for body in "$@"; do
    i=$((i + 1))
    {
      echo '\set VERBOSITY verbose'
      echo "$IDS_SET"
      echo 'begin;'
      echo "$body"
      if [ "$i" = 1 ]; then echo "select pg_sleep(2) as conc_$name;"; fi
      echo 'commit;'
    } > "$D/conc_${name}_$i.sql"
    psql_db -d "$DB" -At < "$D/conc_${name}_$i.sql" > "$D/conc_${name}_$i.out" 2>&1 &
    pids+=("$!")
    if [ "$i" = 1 ]; then
      # 세션 1 이 pg_sleep 에 들어갈 때까지 (최대 5초) 기다림 → 순서가 늘 같음 (느린 컴퓨터에서도 흔들리지 않게)
      for n in $(seq 50); do
        [ "$(q "select count(*) from pg_stat_activity where query like 'select pg_sleep(2) as conc\_$name;%' and state = 'active'")" = 1 ] && break
        sleep 0.1
      done
    else
      sleep 0.3
    fi
  done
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

# ① 버리는 DB: 지금까지 만든 postgres DB(가짜 Supabase + 마이그레이션 + 도우미)를 그대로 복사
psql_db -d postgres -v ON_ERROR_STOP=1 -c "drop database if exists $DB" -c "create database $DB template postgres" >/dev/null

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
-- (l) 8일 전에 로그인만 한 계정 (매일 정리 대상)
select test.user('c6u');
update auth.users set created_at = now() - interval '8 days' where id = test.uid('c6u');
SQL
# 고정 데이터 id 를 psql 변수로 (:'id_cc1' 처럼 씀)
IDS_SET="$(q "select string_agg(format('\\set id_%s %s', name, id), E'\\n' order by name) from test.ids")"
JOIN_CODE="$(q "select invite_code from public.teams where id = (select id from test.ids where name = 'tj')")"
C1_CODE="$(q "select invite_code from public.teams where id = (select id from test.ids where name = 'c1t')")"
C2_CODE="$(q "select invite_code from public.teams where id = (select id from test.ids where name = 'c2t')")"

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

# 세션 출력에 이 글자(정규식)가 없어야 함
no_out() {   # no_out 이름 정규식 설명
  if grep -q -E "$2" "$D"/conc_"$1"_*.out; then fail "$3"; fi
  echo "  ✓ $3"
}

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

echo "  (l) 막 가입 중인 오래된 계정 + 매일 정리 동시 (정리는 잡혀 있는 계정을 건너뜀)"
conc l "select test.login('c6u'); select public.register_member('1.1'); select 'registered';" \
       "select test.admin(); select private.purge_all();"
count_out l registered 1 "가입 성공"
expect "select count(*) from private.member_status where user_id = test.uid('c6u')" 1 "가입한 계정은 남음"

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

# ③ 정리
psql_db -d postgres -c "drop database $DB" >/dev/null
echo "  ✓ 교착 없음"
