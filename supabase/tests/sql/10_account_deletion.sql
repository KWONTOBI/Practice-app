-- 10 계정 삭제: 얽힌 것이 많은 사용자를 지워도 에러 없이, 팀은 넘어가고, 신고자 칸은 비고, 파일 주인 표시는 null
begin;
select test.admin();
select test.member(n) from unnest(array['dx', 'dy', 'dz', 'dw', 'dv']) n;
select test.member('dkid', current_date + 200);

-- dx 를 복잡하게: 팀장(팀원 있음) + 혼자 팀장 + 다른 팀 팀원 + 글(반응·신고 받음) + 남의 글에 반응·신고 + 친구·요청·차단
-- (dy 가 가장 오래된 팀원)
select test.team('dx', array['dy', 'dz']) as t \gset tx_
select test.team('dx') as t \gset tsolo_
select test.team('dw', array['dx']) as t \gset tw_
select test.befriend('dx', 'dy');
select test.befriend('dx', 'dkid');
insert into public.friend_requests (from_id, to_id) values (test.uid('dx'), test.uid('dz')), (test.uid('dw'), test.uid('dx'));
insert into public.blocks (blocker_id, blocked_id) values (test.uid('dx'), test.uid('dv')), (test.uid('dv'), test.uid('dw'));
select test.post('dx', 'public') as p \gset xp_
select test.post('dx', 'team', :'tx_t') as p \gset xt_
select test.ready_post('dy') as p \gset yp_
select test.ready_post('dy') as p \gset yp2_
select test.login('dy');
select public.set_reaction(:'xp_p', 'like');
select public.report_post(:'xp_p', 'spam');
select test.login('dx');
select public.set_reaction(:'yp_p', 'like');
select public.report_post(:'yp2_p', 'spam');
select public.report_user(test.uid('dz'), 'abuse');
-- dx 가 올렸지만 글이 없는 파일 (고아 파일)
select * from public.create_post(test.goal_id(), '초안', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset draft_
select storage_mock.upload('recordings', :'draft_audio_path', 'audio/mp4', 100);
select test.admin();
-- dkid 는 동의받은 아이 (보호자 동의 줄 있음), 글도 있음
select test.post('dkid', 'friends') as p \gset kp_

-- 1) 앱 탈퇴 (delete_my_account): 에러 없음
select test.login('dx');
select test.no_error('select public.delete_my_account()', 'dx 탈퇴');
select test.admin();
select test.ok(not exists (select 1 from auth.users where id = test.uid('dx')), 'auth.users 에서 사라짐');
select test.ok(not exists (select 1 from public.profiles where id = test.uid('dx')), '프로필 사라짐');
select test.ok(not exists (select 1 from private.member_status where user_id = test.uid('dx')), '가입 정보 사라짐');
select test.ok(not exists (select 1 from private.rate_events where user_id = test.uid('dx')), '횟수 기록 사라짐');
select test.ok(not exists (select 1 from public.posts where author_id = test.uid('dx')), '글 사라짐');
select test.ok(not exists (select 1 from public.reactions where user_id = test.uid('dx') or post_author_id = test.uid('dx')), '반응 사라짐 (준 것·받은 것)');
select test.ok(not exists (select 1 from public.friendships where test.uid('dx') in (user_a, user_b)), '친구 사라짐');
select test.ok(not exists (select 1 from public.friend_requests where test.uid('dx') in (from_id, to_id)), '요청 사라짐');
select test.ok(not exists (select 1 from public.blocks where test.uid('dx') in (blocker_id, blocked_id)), '차단 사라짐');
select test.ok(exists (select 1 from public.blocks where blocker_id = test.uid('dv') and blocked_id = test.uid('dw')), '남의 차단은 그대로');
select test.ok(not exists (select 1 from public.team_members where user_id = test.uid('dx')), '팀원 줄 사라짐');
-- 팀: 팀원 있던 팀은 dy 에게, 혼자 팀은 삭제, 남의 팀은 그대로
select test.eq((select owner_id from public.teams where id = :'tx_t'), test.uid('dy'), '팀은 가장 오래된 팀원에게');
select test.eq((select count(*)::int from public.team_members where team_id = :'tx_t'), 2, '남은 팀원 2명');
select test.ok(not exists (select 1 from public.teams where id = :'tsolo_t'), '혼자 팀 삭제');
select test.eq((select owner_id from public.teams where id = :'tw_t'), test.uid('dw'), '남의 팀 그대로');
-- 신고: dx 가 한 신고는 reporter_id null 로 남고, dx 를 향한 신고도 남음 (대상 null + 닉네임·탈퇴 시각, 1년 뒤 정리)
select test.eq((select count(*)::int from public.reports where reporter_id is null and post_id = :'yp2_p'), 1, 'dx 가 한 글 신고 남음 (신고자 null)');
select test.eq((select count(*)::int from public.reports where reporter_id is null and target_user_id = test.uid('dz')), 1, 'dx 가 한 사람 신고 남음');
select test.ok(not exists (select 1 from public.reports where target_user_id = test.uid('dx')), 'dx id 는 신고에 안 남음');
select test.eq((select count(*)::int from public.reports r
                where r.reporter_id = test.uid('dy') and r.target_user_id is null and r.target_nickname = 'dx'
                  and r.target_deleted_at is not null and r.post_id is null and r.post_title is not null), 1,
               'dx 를 향한 신고는 남음 (닉네임·제목·탈퇴 시각)');
select test.ok(exists (select 1 from private.mod_open_reports where target_user_id is null and author_nickname = 'dx'
                         and target_deleted_at is not null and reporters = 1), '운영자 목록에도 남음');
-- 파일 줄: 주인 표시 null (파일 자체는 운영자가 지움 → mod_orphan_files 에 나옴)
select test.eq((select count(*)::int from storage.objects where name like test.uid('dx')::text || '/%'), 3, 'dx 파일 줄 3개 남음');
select test.ok(not exists (select 1 from storage.objects where owner = test.uid('dx') or owner_id = test.uid('dx')::text), '파일 주인 표시 null');
update storage.objects set created_at = now() - interval '2 days' where name like test.uid('dx')::text || '/%';
select test.eq((select count(*)::int from private.mod_orphan_files where name like test.uid('dx')::text || '/%'), 3, '고아 파일 뷰에 나옴');
-- 남은 팀원은 새 팀장으로 일함
select test.login('dy');
select test.eq((select role from public.list_my_teams() where team_id = :'tx_t'), 'owner', 'dy 가 팀장');
select test.no_error(format('select public.rotate_team_code(%L)', :'tx_t'), '새 팀장이 코드 새로');

-- 2) 관리자 delete from auth.users 도 팀을 넘김 (동의받은 아이 + 팀장)
select test.admin();
select test.team('dkid', array['dz', 'dw']) as t \gset tk_
select test.team('dz', array['dkid']) as t \gset tz_
delete from auth.users where id = test.uid('dkid');
select test.eq((select owner_id from public.teams where id = :'tk_t'), test.uid('dz'), '관리자 삭제도 팀 넘김');
select test.ok(not exists (select 1 from private.guardian_consents where child_id = test.uid('dkid')), '동의 기록 사라짐');
select test.ok(not exists (select 1 from public.team_members where user_id = test.uid('dkid')), '아이 팀원 줄 사라짐');
select test.eq((select owner_id from public.teams where id = :'tz_t'), test.uid('dz'), '아이가 팀원이던 팀 그대로');
select test.ok(not exists (select 1 from storage.objects where owner = test.uid('dkid')), '아이 파일 주인 표시 null');

-- 3) 여러 팀의 팀장을 한 번에 지워도 됨 (id 순서로 넘김)
select test.member('dm');
select test.team('dm', array['dy']) from generate_series(1, 5);
delete from auth.users where id = test.uid('dm');
select test.eq((select count(*)::int from public.teams where owner_id = test.uid('dy')), 6, '5개 팀 모두 dy 에게 (+원래 1)');

-- 4) 미가입 사용자·로그인 안 한 delete_my_account
select test.user('dnew');
select test.login('dnew');
select test.no_error('select public.delete_my_account()', '미가입 사용자 탈퇴');
select test.admin();
set local role authenticated;
select test.throws('select public.delete_my_account()', 'not_signed_in', 'claims 없는 탈퇴');
select test.anon();
select test.throws('select public.delete_my_account()', '42501', 'anon 탈퇴');
rollback;
