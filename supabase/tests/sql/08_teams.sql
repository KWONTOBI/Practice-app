-- 08 팀: 초대 코드, 들어가기 상태, 팀장 권한, 넘기기
begin;
select test.admin();
select test.member(n) from unnest(array['ta', 'tb', 'tc', 'td', 'te']) n;

-- 1) 만들기와 코드 형식
select test.login('ta');
select * from public.create_team('  우리 밴드  ') \gset t1_
select test.ok(:'t1_invite_code' ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$', '코드 형식 (8글자, 0·O·1·I·L 없음)');
select test.eq((select name || '|' || role || '|' || member_count || '|' || invite_code from public.list_my_teams()),
               '우리 밴드|owner|1|' || :'t1_invite_code', '내 팀 목록 (이름 다듬기, 팀장, 코드)');
select test.throws($$select public.create_team('a')$$, 'invalid_input', '팀 이름 1글자');
select test.throws($$select public.create_team(repeat('가', 21))$$, 'invalid_input', '팀 이름 21글자');
select test.throws($$select public.create_team(null)$$, 'invalid_input', '팀 이름 null');
select test.throws($$select public.create_team('관리자팀')$$, 'text_not_allowed', '금칙어 팀 이름');
select test.throws($$select public.create_team('band.com')$$, 'text_not_allowed', '링크 팀 이름');
-- 많이 만들어도 코드 형식·유일
select test.admin();
select test.ok(bool_and(c ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'), '코드 1000개 형식')
from (select private.new_invite_code() c from generate_series(1, 1000)) x;
select test.ok(count(distinct c) = count(*), '코드 1000개 서로 다름')
from (select private.new_invite_code() c from generate_series(1, 1000)) x;
-- 하루 3개 만들기 → 4번째 rate_limited
select test.login('ta');
select public.create_team('팀' || n) from generate_series(2, 3) n;
select test.throws($$select public.create_team('팀4')$$, 'rate_limited', '하루 4번째 팀');
select test.reset_rates();

-- 2) 들어가기: 틀린 코드 'invalid' (횟수 소모), 소문자·빈칸·하이픈은 정리, 'joined', 'already'
select test.login('tb');
select test.eq(public.join_team('ZZZZ-ZZZZ'), '{"status": "invalid", "team_id": null, "team_name": null}'::jsonb, '없는 코드');
select test.eq(public.join_team('abc') ->> 'status', 'invalid', '짧은 코드');
select test.eq(public.join_team(null) ->> 'status', 'invalid', '코드 null');
select test.eq(public.join_team(' ' || lower(substr(:'t1_invite_code', 1, 4)) || '-' || lower(substr(:'t1_invite_code', 5)) || ' '),
               jsonb_build_object('status', 'joined', 'team_id', :'t1_team_id'::uuid, 'team_name', '우리 밴드'), '정리된 코드로 joined');
select test.eq(public.join_team(:'t1_invite_code'),
               jsonb_build_object('status', 'already', 'team_id', :'t1_team_id'::uuid, 'team_name', '우리 밴드'), 'already');
-- 지금까지 5번 → 5번 더 틀리면 10번, 11번째는 맞는 코드라도 rate_limited
select public.join_team('WRONGCDE') from generate_series(1, 5);
select test.eq(public.join_team(:'t1_invite_code'), '{"status": "rate_limited", "team_id": null, "team_name": null}'::jsonb,
               '11번째는 맞는 코드라도 rate_limited');
select test.reset_rates();

-- 3) 팀장 아니면 내보내기·코드 새로·지우기 not_team_owner, invite_code 는 null
select test.login('tb');
select test.throws(format('select public.remove_team_member(%L, %L)', :'t1_team_id', test.uid('ta')), 'not_team_owner', '팀원이 내보내기');
select test.throws(format('select public.rotate_team_code(%L)', :'t1_team_id'), 'not_team_owner', '팀원이 코드 새로');
select test.throws(format('select public.delete_team(%L)', :'t1_team_id'), 'not_team_owner', '팀원이 지우기');
select test.eq((select role || '|' || coalesce(invite_code, 'null') from public.list_my_teams() where team_id = :'t1_team_id'),
               'member|null', '팀원은 코드 null');
select test.login('tc');
select test.throws(format('select public.remove_team_member(%L, %L)', :'t1_team_id', test.uid('tb')), 'not_team_owner', '남이 내보내기');
select test.throws(format('select public.delete_team(%L)', gen_random_uuid()), 'not_team_owner', '없는 팀 지우기');
-- 팀원 아니면 list_team_members → not_team_member
select test.throws(format('select public.list_team_members(%L)', :'t1_team_id'), 'not_team_member', '팀원 아님 목록');
select test.throws(format('select public.leave_team(%L)', :'t1_team_id'), 'not_team_member', '팀원 아님 나가기');
select test.login('tb');
select test.eq((select string_agg(nickname || ':' || role, ',' order by nickname) from public.list_team_members(:'t1_team_id')),
               'ta:owner,tb:member', '팀원 목록');
-- 팀장은 코드를 새로 만들 수 있고, 옛 코드는 안 됨
select test.login('ta');
select public.rotate_team_code(:'t1_team_id') as new_code \gset
select test.ok(:'new_code' ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' and :'new_code' <> :'t1_invite_code', '새 코드');
select test.throws(format('select public.remove_team_member(%L, %L)', :'t1_team_id', test.uid('ta')), 'invalid_input', '팀장이 자기 자신 내보내기');
select test.login('tc');
select test.eq(public.join_team(:'t1_invite_code') ->> 'status', 'invalid', '옛 코드');
select test.eq(public.join_team(:'new_code') ->> 'status', 'joined', '새 코드');
-- 팀장이 내보내기
select test.login('ta');
select public.remove_team_member(:'t1_team_id', test.uid('tc'));
select test.eq((select member_count from public.list_my_teams() where team_id = :'t1_team_id'), 2, '내보낸 뒤 2명');
-- 내보내면 초대 코드가 새로 바뀜 → 내보낸 사람은 아는 코드로 다시 못 들어옴 (아래부터는 바뀐 코드를 씀)
select :'new_code' as kicked_code \gset
select invite_code as new_code from public.list_my_teams() where team_id = :'t1_team_id' \gset
select test.ok(:'new_code' ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' and :'new_code' <> :'kicked_code', '내보내면 코드 바뀜');
select test.login('tc');
select test.eq(public.join_team(:'kicked_code') ->> 'status', 'invalid', '내보낸 사람은 옛 코드로 못 들어옴');
select test.reset_rates();

-- 4) 50명이면 'full'
select test.member('fill' || n) from generate_series(1, 48) n;
insert into public.team_members (team_id, user_id) select :'t1_team_id', test.uid('fill' || n) from generate_series(1, 48) n;
select test.login('td');
select test.eq(public.join_team(:'new_code'), '{"status": "full", "team_id": null, "team_name": null}'::jsonb, '50명이면 full');
select test.admin();
select test.eq((select count(*)::int from public.team_members where team_id = :'t1_team_id'), 50, '그대로 50명');
delete from public.team_members where team_id = :'t1_team_id' and user_id in (select test.uid('fill' || n) from generate_series(1, 48) n);
-- 소속 20개면 too_many_teams
select test.team('te') from generate_series(1, 20);
insert into public.team_members (team_id, user_id) select id, test.uid('td') from public.teams where owner_id = test.uid('te');
select test.login('td');
select test.eq(public.join_team(:'new_code') ->> 'status', 'too_many_teams', '소속 20개');
select test.throws($$select public.create_team('스무한번째')$$, 'too_many_teams', '소속 20개면 만들기도 안 됨');
select test.admin();
delete from public.teams where owner_id = test.uid('te');
select test.reset_rates();

-- 5) 팀장이 나가면 가장 오래된 팀원이 팀장, 혼자면 팀 삭제
select test.team('ta', array['tc', 'td', 'tb']) as t \gset t2_
select test.login('ta');
select public.leave_team(:'t2_t');
select test.login('tc');      -- tc 가 가장 먼저 들어옴
select test.eq((select role from public.list_my_teams() where team_id = :'t2_t'), 'owner', '가장 오래된 팀원이 팀장');
select test.ok((select invite_code from public.list_my_teams() where team_id = :'t2_t') is not null, '새 팀장은 코드를 봄');
select test.login('td');
select test.eq((select role from public.list_my_teams() where team_id = :'t2_t'), 'member', '다른 팀원은 그대로');
-- 같은 시각에 들어왔으면 user_id 순서
select test.admin();
update public.team_members set joined_at = '2026-01-01' where team_id = :'t2_t';
select test.login('tc');
select public.leave_team(:'t2_t');
select test.admin();
select test.eq((select owner_id from public.teams where id = :'t2_t'), least(test.uid('td'), test.uid('tb')), '같은 시각이면 user_id 순');
-- 혼자인 팀장이 나가면 팀 삭제, 팀 글은 글쓴이만
select test.login('te');
select * from public.create_team('혼자팀') \gset t3_
select test.ready_post('te', 'team', :'t3_team_id') as p \gset t3p_
select test.login('te');
select public.leave_team(:'t3_team_id');
select test.admin();
select test.ok(not exists (select 1 from public.teams where id = :'t3_team_id'), '혼자면 팀 삭제');
select test.eq((select team_id from public.posts where id = :'t3p_p'), null::uuid, '팀 글 team_id null');
-- 팀장이 팀을 지우면 팀원·코드 모두 사라짐
select test.login('ta');
select public.delete_team(:'t1_team_id');
select test.login('tb');
select test.eq((select count(*)::int from public.list_my_teams() where team_id = :'t1_team_id'), 0, '지운 팀은 목록에 없음');
select test.eq(public.join_team(:'new_code') ->> 'status', 'invalid', '지운 팀 코드');
-- 팀원 목록에서 차단 관계는 빠짐
select test.team('ta', array['tb', 'td']) as t \gset t4_
select test.login('tb');
select public.block_user(test.uid('td'));
select test.eq((select string_agg(nickname, ',' order by joined_at) from public.list_team_members(:'t4_t')), 'ta,tb', '차단한 팀원 빠짐');
select test.login('td');
select test.eq((select string_agg(nickname, ',' order by joined_at) from public.list_team_members(:'t4_t')), 'ta,td', '나를 차단한 팀원 빠짐');
rollback;
