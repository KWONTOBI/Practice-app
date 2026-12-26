-- 13 검토 고침 (가): 피드 색인, 여러 명 한꺼번에 탈퇴, 글자 거르기(모든 나라 글자), 악기 칸,
--    정지·동의 철회된 사람의 프로필 고치기·목록, 버려진 파일, 팀 코드 바꾸기, 팀장 차단, 16MiB
begin;
select test.admin();

-- 1) 피드 색인: 모두 공개 글은 (published_at desc, id desc) 순서로 바로 읽음 (나머지 피드 색인은 15 에서). 옛 색인은 지움
select test.ok(exists (select 1 from pg_indexes
                       where schemaname = 'public' and tablename = 'posts' and indexname = 'posts_public_order'
                         and indexdef like '%(published_at DESC, id DESC)%'
                         and indexdef like '%status = ''ready''::text%'), 'posts_public_order 색인');
select test.ok(not exists (select 1 from pg_indexes where schemaname = 'public' and indexname = 'posts_feed'),
               '옛 posts_feed 색인 없음');

-- 2) 한 명령으로 두 계정을 지워도 남은 팀원이 팀장 (운영자 delete ... where id in (...))
--    팀장이 먼저, 가장 오래된 팀원이 같은 명령에서
select test.member(n) from unnest(array['mo', 'mm', 'mx']) n;
select test.team('mo', array['mm', 'mx']) as t \gset m1_
delete from auth.users where id in (test.uid('mo'), test.uid('mm'));
select test.ok(exists (select 1 from public.teams where id = :'m1_t'), '팀장+첫 팀원 같이 지워도 팀 남음');
select test.eq((select owner_id from public.teams where id = :'m1_t'), test.uid('mx'), '남은 mx 가 팀장');
--    순서 반대: 가장 오래된 팀원이 먼저, 팀장이 나중
select test.member(n) from unnest(array['nm1', 'nm2', 'nx']) n;
select test.team('nm2', array['nm1', 'nx']) as t \gset m2_
delete from auth.users where id in (test.uid('nm1'), test.uid('nm2'));
select test.ok(exists (select 1 from public.teams where id = :'m2_t'), '첫 팀원+팀장 같이 지워도 팀 남음');
select test.eq((select owner_id from public.teams where id = :'m2_t'), test.uid('nx'), '남은 nx 가 팀장');

-- 3) 글자 거르기: 모든 나라 글자 금칙어, 전각 숫자, 첫가끝 자모, 보이지 않는 글자
select test.member('fa');
select private.mod_add_banned_term('СУКА');      -- 대문자·키릴 문자도 같은 모양으로 저장
select test.ok(exists (select 1 from private.banned_terms where term = 'сука'), '키릴 금칙어는 소문자로 저장');
select private.mod_add_banned_term(' с у к а ');   -- 같은 모양이면 하나만
select test.eq((select count(*)::int from private.banned_terms where term = 'сука'), 1, '같은 금칙어는 하나');
select test.throws($$select private.mod_add_banned_term('!')$$, 'invalid_input', '다듬으면 1글자인 금칙어');
select test.login('fa');
select test.throws($$select public.create_post('k1', 'Сука привет', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '키릴 금칙어 제목');
select test.throws($$select public.create_post('k2', 'с.у.к.а', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '점으로 끊은 키릴 금칙어 제목');
select test.throws($$select public.create_team('сука팀')$$, 'text_not_allowed', '키릴 금칙어 팀 이름');
select test.throws($$select public.create_post('k3', '운영자 공지', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '운영자는 여전히 막힘');
select test.throws($$select public.create_post('k4', '운 영 자', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '띄어 쓴 운영자');
select test.throws($$select public.create_post('k5', '０１０-１２３４-５６７８', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '전각 숫자 전화번호');
select test.throws($$select public.create_post('k6', E'\u110B\u116E\u11AB\u110B\u1167\u11BC\u110C\u1161 공지', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '첫가끝 자모로 쓴 운영자');
select test.throws($$select public.create_post('k7', E'\u202E자영운 공지', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '제목 U+202E (방향 바꾸기)');
select test.throws($$select public.create_post('k8', E'연\u200B습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '제목 U+200B (보이지 않는 글자)');
select test.throws($$select public.create_team(E'\u202E자영운팀')$$, 'text_not_allowed', '팀 이름 U+202E');
select test.throws($$select public.create_post('k9', '공지', '곡', '{"artist":"ｗｗｗ．ｅｖｉｌ．ｃｏｍ"}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '상세값 전각 링크');
-- 평범한 글은 그대로 (여러 나라 글자, 이모지)
select test.ok((select post_id is not null from public.create_post('k10', 'Привет мир 練習 🎸', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)),
               '여러 나라 글자·이모지 제목은 됨');
select test.reset_rates();
--    norm_text 는 서버 안에서만
select test.ok(not has_function_privilege('authenticated', 'private.norm_text(text)', 'execute'), 'norm_text 는 앱이 못 부름');
select test.eq(private.norm_text('  Ａ-Ｂ_c.1 '), 'abc1', 'norm_text: 전각·기호·띄어쓰기');
select test.eq(private.norm_text(E'\u110B\u116E\u11AB \u110B\u1167\u11BC\u110C\u1161'), '운영자', 'norm_text: 자모 사이 띄어쓰기');
--    금칙어 표 다시 맞추기는 여러 번 해도 같음
select count(*) as terms_before from private.banned_terms \gset
insert into private.banned_terms (term)
select distinct private.norm_text(b.term) from private.banned_terms b
where b.how = 'loose' and char_length(private.norm_text(b.term)) between 2 and 30
on conflict do nothing;
delete from private.banned_terms b where b.how = 'loose' and b.term <> private.norm_text(b.term);
select test.eq((select count(*) from private.banned_terms), :terms_before::bigint, '금칙어 다시 맞추기 두 번째는 그대로');
select test.ok(bool_and(term = case when how = 'loose' then private.norm_text(term) else private.norm_words(term) end), '금칙어는 모두 다듬어진 모양') from private.banned_terms;

-- 4) 악기 칸도 거름 (글과 프로필, 둘 다 남에게 보임)
select test.login('fa');
select test.throws($$select public.create_post('i1', '연습', '기타', '{}', '010 1234 5678', current_date, 'friends', null, 'm4a', 60)$$,
                   'text_not_allowed', '글 악기 칸 전화번호');
select test.throws($$select public.create_post('i2', '연습', '기타', '{}', '운영자', current_date, 'friends', null, 'm4a', 60)$$,
                   'text_not_allowed', '글 악기 칸 금칙어');
select test.throws($$select public.create_post('i3', '연습', '기타', '{}', 'open.kakao.com/o/x', current_date, 'friends', null, 'm4a', 60)$$,
                   'text_not_allowed', '글 악기 칸 링크');
select test.throws($$select public.create_post('i4', '연습', '기타', '{}', E'드\n럼', current_date, 'friends', null, 'm4a', 60)$$,
                   'invalid_input', '글 악기 칸 줄바꿈');
select test.throws($$update public.profiles set instrument = '010 1234 5678' where id = auth.uid()$$,
                   'text_not_allowed', '프로필 악기 칸 전화번호');
select test.throws($$update public.profiles set instrument = '운영자 공식' where id = auth.uid()$$,
                   'text_not_allowed', '프로필 악기 칸 금칙어');
select test.throws($$update public.profiles set instrument = E'드\t럼' where id = auth.uid()$$,
                   'invalid_input', '프로필 악기 칸 탭 글자');
update public.profiles set instrument = '우쿨렐레' where id = auth.uid();
select test.eq((select instrument from public.profiles where id = auth.uid()), '우쿨렐레', '평범한 악기는 됨');
--    예전에 들어간 악기 값은 그대로 두고 닉네임만 바꿀 수 있음 (악기를 바꿀 때만 검사)
select test.admin();
set local session_replication_role = replica;
update public.profiles set instrument = '010 1234 5678' where id = test.uid('fa');
set local session_replication_role = origin;
select test.login('fa');
update public.profiles set nickname = 'fa_new' where id = auth.uid();
select test.eq((select nickname from public.profiles where id = auth.uid()), 'fa_new', '예전 악기 값이 있어도 닉네임은 바뀜');
select test.admin();
update public.profiles set instrument = '드럼' where id = test.uid('fa');
--    관리자도 악기 칸 거르기는 똑같이
select test.throws($$update public.profiles set instrument = '운영자' where id = md5('fa')::uuid$$,
                   'text_not_allowed', '관리자도 금칙어 악기는 못 넣음');

-- 5) 정지·동의 철회된 사람은 내 프로필(닉네임·악기)을 못 바꿈. 관리자는 바꿀 수 있음
select test.member('ps');
select test.member('pw', current_date + 300);
select test.member('pz');
select private.mod_suspend(test.uid('ps'), 'infinity', '시험');
select private.mod_withdraw_consent('parent-pw@example.com');
select test.login('ps');
select test.throws($$update public.profiles set nickname = 'ps_new' where id = auth.uid()$$, 'suspended', '정지: 닉네임 못 바꿈');
select test.throws($$update public.profiles set instrument = '피아노' where id = auth.uid()$$, 'suspended', '정지: 악기 못 바꿈');
select test.login('pw');
select test.throws($$update public.profiles set nickname = 'pw_new' where id = auth.uid()$$,
                   'consent_withdrawn', '동의 철회: 닉네임 못 바꿈');
select test.admin();
update public.profiles set nickname = 'ps_admin' where id = test.uid('ps');
select test.eq((select nickname from public.profiles where id = test.uid('ps')), 'ps_admin', '관리자는 정지된 사람 닉네임을 바꿈');
--    정지가 끝나면 다시 바꿀 수 있음
update private.member_status set suspended_until = now() - interval '1 second' where user_id = test.uid('ps');
select test.login('ps');
update public.profiles set nickname = 'ps_back' where id = auth.uid();
select test.eq((select nickname from public.profiles where id = auth.uid()), 'ps_back', '정지가 끝나면 닉네임 바뀜');

-- 6) 동의 철회는 만 14세가 지나도 계속 멈춤 (철회 기록이 남아 있는 동안)
select test.member('wk', current_date + 10);
select test.member('wf');
select test.befriend('wk', 'wf');
select test.post('wk', 'friends') as p \gset wk_
select private.mod_withdraw_consent('parent-wk@example.com');
update private.member_status set minor_until = current_date - 1 where user_id = test.uid('wk');
select test.ok(not private.is_active(test.uid('wk')), '철회 + 만 14세 지남: 활동 중 아님');
select test.login('wf');
select test.ok(not test.feed_has(:'wk_p'), '철회 + 만 14세 지남: 친구 피드에 안 보임');
select test.login('wk');
select test.throws($$select public.get_feed('all')$$, 'consent_withdrawn', '철회 + 만 14세 지남: 읽기 막힘');
select test.throws($$select public.create_post('w1', '연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'consent_withdrawn', '철회 + 만 14세 지남: 쓰기 막힘');
select test.eq((public.my_sharing_status() ->> 'consent_ok')::boolean, false, '철회 + 만 14세 지남: consent_ok=false');

-- 7) 정지·동의 철회된 사람은 친구·팀원 목록에서 빠짐 (피드·친구 찾기와 같게)
select test.member('lk', current_date + 365);
select test.member('lkf', current_date + 400);
select test.member('la');
select test.member('lb');
select test.befriend('lk', 'lkf');
select test.befriend('lb', 'la');
select test.team('la', array['lk', 'lb']) as t \gset l_
insert into public.friend_requests (from_id, to_id) values (test.uid('lk'), test.uid('la'));
select private.mod_withdraw_consent('parent-lk@example.com');
select private.mod_suspend(test.uid('lb'), 'infinity', '시험');
select test.login('lkf');
select test.ok(not exists (select 1 from public.list_friends() where user_id = test.uid('lk')), '철회된 아이는 친구 목록에서 빠짐');
select test.login('la');
select test.ok(not exists (select 1 from public.list_friends() where user_id = test.uid('lk')), '철회된 아이의 대기 요청 안 보임');
select test.ok(not exists (select 1 from public.list_friends() where user_id = test.uid('lb')), '정지된 친구 안 보임');
select test.eq((select string_agg(nickname, ',' order by joined_at) from public.list_team_members(:'l_t')), 'la',
               '철회·정지된 팀원 안 보임');
select test.eq((select member_count from public.list_my_teams() where team_id = :'l_t'), 1, '인원도 활동 중인 사람만');
--    철회된 아이의 요청을 수락해도 친구가 안 되고 요청만 지워짐
select public.respond_friend_request(test.uid('lk'), true);
select test.admin();
select test.ok(not private.are_friends(test.uid('lk'), test.uid('la')), '철회된 아이 요청 수락 → 친구 안 됨');
select test.ok(not exists (select 1 from public.friend_requests where from_id = test.uid('lk')), '그 요청은 지워짐');
--    정지된 사람 자신은 팀원 목록·인원에 자기를 셈
select test.login('lb');
select test.eq((select member_count from public.list_my_teams() where team_id = :'l_t'), 2, '정지된 사람 자신에게는 나 + 활동 중인 사람');
--    정지가 끝나면 다시 보임
select test.admin();
update private.member_status set suspended_until = now() - interval '1 second' where user_id = test.uid('lb');
select test.login('la');
select test.ok(exists (select 1 from public.list_friends() where user_id = test.uid('lb')), '정지가 끝나면 친구 목록에 다시 보임');
--    보낸 요청 50개 한도: 활동 중이 아닌 상대에게 보낸 요청은 세지 않음
select test.member('cap');
select test.member('cap' || i) from generate_series(1, 51) i;
insert into public.friend_requests (from_id, to_id) select test.uid('cap'), test.uid('cap' || i) from generate_series(1, 50) i;
select test.login('cap');
select test.eq(public.send_friend_request('cap51'), 'limit', '보낸 요청 50개면 limit');
select test.admin();
select private.mod_suspend(test.uid('cap1'), 'infinity', '시험');
select test.reset_rates();
select test.login('cap');
select test.eq(public.send_friend_request('cap51'), 'sent', '정지된 상대에게 보낸 요청은 한도에 안 셈');
select test.reset_rates();

-- 8) 글이 없는 내 파일이 20개 이상이면 새 글을 못 만듦 → 지우면 다시 됨
select test.member('of');
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
select 'recordings', test.uid('of')::text || '/' || gen_random_uuid() || '.m4a', test.uid('of'), test.uid('of')::text,
       '{"size": 1000, "mimetype": "audio/mp4"}'
from generate_series(1, 20);
select test.login('of');
select test.eq((select count(*)::int from public.my_orphan_files()), 20, '버려진 파일 20개');
select test.throws($$select public.create_post('o1', '연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'rate_limited', '버려진 파일 20개면 rate_limited');
select test.admin();
select test.eq((select count(*)::int from private.rate_events where user_id = test.uid('of')), 0, '그때는 횟수를 안 씀');
select test.login('of');
select storage_mock.remove('recordings', array[(select f from public.my_orphan_files() f limit 1)]);
select test.ok((select post_id is not null from public.create_post('o2', '연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)),
               '19개로 줄면 다시 됨');
select test.reset_rates();

-- 9) 팀원을 내보내면 초대 코드가 바뀜 → 내보낸 사람은 아는 코드로 다시 못 들어옴
select test.member(n) from unnest(array['ko', 'kt', 'km']) n;
select test.login('ko');
select * from public.create_team('케이팀') \gset k_
select test.login('kt');
select test.eq(public.join_team(:'k_invite_code') ->> 'status', 'joined', '들어감');
select test.login('ko');
select public.remove_team_member(:'k_team_id', test.uid('kt'));
select invite_code as k_code2 from public.list_my_teams() where team_id = :'k_team_id' \gset
select test.ok(:'k_code2' <> :'k_invite_code', '내보내면 코드 바뀜');
select test.login('kt');
select test.eq(public.join_team(:'k_invite_code') ->> 'status', 'invalid', '내보낸 사람은 옛 코드로 못 들어옴');
--    팀에 없는 사람을 내보내면 코드는 그대로
select test.login('ko');
select public.remove_team_member(:'k_team_id', test.uid('km'));
select test.eq((select invite_code from public.list_my_teams() where team_id = :'k_team_id'), :'k_code2', '없는 사람 내보내기는 코드 그대로');
select test.login('km');
select test.eq(public.join_team(:'k_code2') ->> 'status', 'joined', '새 코드로는 들어감');
select test.reset_rates();

-- 10) 팀장이 차단한 사람은 코드가 있어도 못 들어옴. 팀장은 자기가 차단한 팀원도 봄(내보낼 수 있게)
select test.member(n) from unnest(array['bo', 'bs', 'bm', 'bq']) n;
select test.login('bo');
select * from public.create_team('비팀') \gset b_
select public.block_user(test.uid('bs'));
select test.login('bm');
select test.eq(public.join_team(:'b_invite_code') ->> 'status', 'joined', '평범한 사람은 들어감');
select test.login('bs');
select test.eq(public.join_team(:'b_invite_code'), jsonb_build_object('status', 'invalid', 'team_id', null, 'team_name', null),
               '팀장이 차단한 사람은 없는 코드와 똑같이 invalid');
select test.login('bq');
select test.eq(public.join_team(:'b_invite_code') ->> 'status', 'joined', 'bq 들어감');
--    들어온 뒤에 팀장이 차단해도 팀장 목록에는 보임 (내보낼 수 있게)
select test.login('bo');
select public.block_user(test.uid('bq'));
select test.ok(exists (select 1 from public.list_team_members(:'b_team_id') where user_id = test.uid('bq')),
               '팀장은 자기가 차단한 팀원도 봄');
select public.remove_team_member(:'b_team_id', test.uid('bq'));
select test.ok(not exists (select 1 from public.list_team_members(:'b_team_id') where user_id = test.uid('bq')), '그리고 내보냄');
--    팀장을 차단한 팀원은 팀장에게 안 보임 (차단 사실을 알리지 않음)
select test.login('bm');
select public.block_user(test.uid('bo'));
select test.login('bo');
select test.eq((select string_agg(nickname, ',' order by joined_at) from public.list_team_members(:'b_team_id')), 'bo',
               '나(팀장)를 차단한 팀원은 안 보임');
select test.login('bm');
select test.eq((select string_agg(nickname, ',' order by joined_at) from public.list_team_members(:'b_team_id')), 'bm',
               '내가 차단한 팀장은 나에게 안 보임');
select test.reset_rates();

-- 11) 녹음 크기 한도 16MiB (16777216 바이트) — 버킷과 finish_post 가 같음
select test.member('sz');
select test.login('sz');
select * from public.create_post('s1', '연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset s1_
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 16777217)$$, :'s1_audio_path'),
                   'storage_413', '버킷: 16MiB + 1 거절');
select storage_mock.upload('recordings', :'s1_audio_path', 'audio/mp4', 16777216);
select test.no_error(format('select public.finish_post(%L)', :'s1_post_id'), '16MiB 정확히는 통과');
select * from public.create_post('s2', '연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset s2_
select test.admin();
insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
values ('recordings', :'s2_audio_path', test.uid('sz'), test.uid('sz')::text, '{"size": 16777217, "mimetype": "audio/mp4"}');
select test.login('sz');
select test.throws(format('select public.finish_post(%L)', :'s2_post_id'), 'upload_invalid', 'finish_post: 16MiB + 1 거절');
select test.admin();
select test.eq((select file_size_limit from storage.buckets where id = 'recordings'), 16777216::bigint, '버킷 한도 16777216');
rollback;
