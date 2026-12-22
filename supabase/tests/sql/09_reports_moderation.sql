-- 09 신고·자동 숨김·운영자 함수
begin;
select test.admin();
select test.member(n) from unnest(array['ma', 'm1', 'm2', 'm3', 'm4']) n;
select test.member('mkid', current_date + 400);
select test.ready_post('ma') as p \gset a1_
select test.ready_post('ma') as p \gset a2_
select test.ready_post('ma') as p \gset a3_
select test.ready_post('mkid', 'friends') as p \gset k1_
select test.befriend('mkid', 'm1');
select test.befriend('mkid', 'm2');

-- 1) 내 글 신고 → own_post, 틀린 사유 → invalid_input, 없는 글·안 보이는 글 → not_found
select test.login('ma');
select test.throws(format($$select public.report_post(%L, 'spam')$$, :'a1_p'), 'own_post', '내 글 신고');
select test.login('m1');
select test.throws(format($$select public.report_post(%L, 'boring')$$, :'a1_p'), 'invalid_input', '틀린 사유');
select test.throws(format($$select public.report_post(%L, null)$$, :'a1_p'), 'invalid_input', '사유 null');
select test.throws(format($$select public.report_post(%L, 'spam')$$, gen_random_uuid()), 'not_found', '없는 글 신고');
select test.login('m3');
select test.throws(format($$select public.report_post(%L, 'spam')$$, :'k1_p'), 'not_found', '안 보이는 글 신고');

-- 2) 중복 신고는 한 번만 셈, 신고자에게는 바로 안 보임, 서로 다른 3번째 신고자가 숨김
select test.login('m1');
select test.ok(test.feed_has(:'a1_p'), '신고 전 보임');
select public.report_post(:'a1_p', 'spam');
select test.ok(not test.feed_has(:'a1_p'), '신고자에게는 바로 안 보임');
select public.report_post(:'a1_p', 'abuse');        -- 두 번째 (이미 신고함 → 조용히 끝)
select public.report_post(:'a1_p', 'hate');
select test.admin();
select test.eq((select count(*)::int from public.reports where post_id = :'a1_p'), 1, '같은 사람 신고는 1줄');
select test.ok((select hidden_at is null from public.posts where id = :'a1_p'), '1명 → 안 숨김');
select test.login('m2');
select public.report_post(:'a1_p', 'spam');
select test.admin();
select test.ok((select hidden_at is null from public.posts where id = :'a1_p'), '2명 → 안 숨김');
select test.login('m3');
select test.ok(test.feed_has(:'a1_p'), '3번째 신고자 신고 전');
select public.report_post(:'a1_p', 'other');
select test.admin();
select test.eq((select hidden_reason from public.posts where id = :'a1_p' and hidden_at is not null), 'reports', '3명 → 숨김');
select test.login('m4');
select test.ok(not test.feed_has(:'a1_p'), '숨김 글은 다른 사람에게 안 보임');
select test.login('ma');
select test.eq((select f.hidden from public.get_feed('mine') f where f.id = :'a1_p'), true, '글쓴이는 숨김 표시로 봄');
-- 숨김 글을 이미 신고한 사람이 다시 신고해도 조용히 끝
select test.login('m1');
select test.no_error(format($$select public.report_post(%L, 'spam')$$, :'a1_p'), '숨김 뒤 같은 사람 다시 신고');

-- 3) 만 14세 미만 글쓴이 + child_safety 1번 → 숨김, 어른 글쓴이 + child_safety 1번 → 안 숨김
select test.login('m1');
select public.report_post(:'k1_p', 'child_safety');
select test.admin();
select test.ok((select hidden_at is not null from public.posts where id = :'k1_p'), '미성년 글 child_safety 1번 → 숨김');
select test.login('m2');
select public.report_post(:'a2_p', 'child_safety');
select test.admin();
select test.ok((select hidden_at is null from public.posts where id = :'a2_p'), '어른 글 child_safety 1번 → 안 숨김');
-- 미성년 글이라도 다른 사유 1번은 안 숨김
select test.ready_post('mkid', 'friends') as p \gset k2_
select test.login('m2');
select public.report_post(:'k2_p', 'spam');
select test.admin();
select test.ok((select hidden_at is null from public.posts where id = :'k2_p'), '미성년 글 spam 1번 → 안 숨김');

-- 4) mod_hide_post(false) → review_locked, 그 뒤 신고로 다시 안 숨김
select private.mod_hide_post(:'a1_p', false);
select test.ok((select hidden_at is null and review_locked from public.posts where id = :'a1_p'), '숨김 풀기 + review_locked');
select test.eq((select string_agg(distinct status, ',') from public.reports where post_id = :'a1_p'), 'dismissed', '신고는 dismissed');
select test.login('m4');
select test.ok(test.feed_has(:'a1_p'), '풀린 글 다시 보임');
select public.report_post(:'a1_p', 'spam');
select test.member('m5');
select test.member('m6');
select test.login('m5');
select public.report_post(:'a1_p', 'spam');
select test.login('m6');
select public.report_post(:'a1_p', 'spam');
select test.admin();
select test.ok((select hidden_at is null from public.posts where id = :'a1_p'), 'review_locked 글은 3명이 신고해도 안 숨김');
-- mod_hide_post(true) 는 숨기고 신고를 actioned 로
select private.mod_hide_post(:'a1_p', true);
select test.ok((select hidden_reason = 'moderator' and hidden_at is not null from public.posts where id = :'a1_p'), '운영자 숨김');
select test.eq((select count(*)::int from public.reports where post_id = :'a1_p' and status = 'open'), 0, '열린 신고 없음');
select test.throws(format('select private.mod_hide_post(%L, true)', gen_random_uuid()), 'not_found', '없는 글 숨김');

-- 5) 글쓴이가 신고받은 글을 지워도 신고 줄은 남음 (post_id null, 제목 유지, mod_open_reports 에 보임)
select test.login('m3');
select public.report_post(:'a3_p', 'spam');
select test.login('ma');
select public.delete_post(:'a3_p');
select test.admin();
select test.eq((select count(*)::int from public.reports where post_id is null and post_title = '빠른 글'
                and reporter_id = test.uid('m3') and target_user_id = test.uid('ma') and status = 'open'), 1, '지운 글의 신고 줄');
select test.ok(exists (select 1 from private.mod_open_reports where post_id is null and kind = 'post'
                       and target_user_id = test.uid('ma') and title = '빠른 글' and reporters = 1), 'mod_open_reports 에 보임');
-- 열린 신고 뷰: 글별로 신고자 수·사유
select test.eq((select reporters::int from private.mod_open_reports where post_id = :'a2_p'), 1, '뷰 신고자 수');
select test.eq((select reasons from private.mod_open_reports where post_id = :'a2_p'), array['child_safety'], '뷰 사유');
select test.eq((select author_is_minor from private.mod_open_reports where post_id = :'k2_p'), true, '뷰 미성년 표시');

-- 6) report_user 두 번 → 열린 신고 1줄
select test.login('m4');
select public.report_user(test.uid('ma'), 'abuse');
select public.report_user(test.uid('ma'), 'spam');
select test.throws(format($$select public.report_user(%L, 'spam')$$, test.uid('m4')), 'invalid_input', '나 자신 신고');
select test.throws(format($$select public.report_user(%L, 'spam')$$, test.uid('nobody')), 'not_found', '없는 사람 신고');
select test.throws(format($$select public.report_user(%L, 'x')$$, test.uid('ma')), 'invalid_input', '틀린 사유');
select test.admin();
select test.eq((select count(*)::int from public.reports where kind = 'user' and reporter_id = test.uid('m4') and status = 'open'), 1,
               '사람 신고 열린 것 1줄');
select test.ok(exists (select 1 from private.mod_open_reports where kind = 'user' and target_user_id = test.uid('ma')), '사람 신고 뷰');
-- 처리된 뒤에는 다시 신고할 수 있음
update public.reports set status = 'dismissed' where kind = 'user' and reporter_id = test.uid('m4');
select test.login('m4');
select public.report_user(test.uid('ma'), 'spam');
select test.admin();
select test.eq((select count(*)::int from public.reports where kind = 'user' and reporter_id = test.uid('m4')), 2, '처리 뒤 다시 신고');

-- 7) 하루 20번 신고 → rate_limited
select test.reset_rates();
select test.ready_post('ma') from generate_series(1, 21);
select test.login('m6');
select public.report_post(p.id, 'spam')
from (select id from public.get_feed('all', null, null, null, 50) f where f.author_id = test.uid('ma') limit 20) p;
select test.throws(format($$select public.report_user(%L, 'spam')$$, test.uid('m1')), 'rate_limited', '21번째 신고');

-- 8) authenticated 는 운영자 함수·뷰를 못 씀 (42501)
select test.login('m1');
select test.throws(format('select private.mod_hide_post(%L, false)', :'a1_p'), '42501', 'mod_hide_post');
select test.throws(format('select private.mod_delete_post(%L)', :'a1_p'), '42501', 'mod_delete_post');
select test.throws(format($$select private.mod_suspend(%L, 'infinity', 'x')$$, test.uid('m2')), '42501', 'mod_suspend');
select test.throws($$select * from private.mod_withdraw_consent('a@b.com')$$, '42501', 'mod_withdraw_consent');
select test.throws($$select private.mod_add_banned_term('나쁜말')$$, '42501', 'mod_add_banned_term');
select test.throws($$select private.purge_all()$$, '42501', 'purge_all');
select test.throws($$select * from private.mod_open_reports$$, '42501', 'mod_open_reports 뷰');
select test.throws($$select * from private.mod_orphan_files$$, '42501', 'mod_orphan_files 뷰');
select test.anon();
select test.throws($$select private.purge_all()$$, '42501', 'anon purge_all');

-- 9) 운영자 함수들 (관리자)
select test.admin();
select private.mod_suspend(test.uid('m2'), 'infinity', repeat('x', 300));
select test.eq((select char_length(suspend_reason) from private.member_status where user_id = test.uid('m2')), 200, '정지 사유 200자');
select test.login('m2');
select test.eq(public.my_sharing_status() ->> 'suspended_until', 'infinity', '영구 정지');
select test.admin();
select private.mod_suspend(test.uid('m2'), null, null);
select test.login('m2');
select test.eq(public.my_sharing_status() ->> 'suspended_until', null::text, '정지 풀기');
select test.admin();
select test.throws(format($$select private.mod_suspend(%L, now(), 'x')$$, test.uid('nobody')), 'not_found', '없는 회원 정지');
select test.eq(private.mod_delete_post(:'a2_p'), test.uid('ma')::text || '/' || :'a2_p' || '.m4a', 'mod_delete_post 경로');
select test.eq((select status from public.reports where post_title is not null and reporter_id = test.uid('m2') and post_id is null
                and reason = 'child_safety'), 'actioned', '운영자가 지운 글 신고는 actioned');
select private.mod_add_banned_term(' 나쁜-말 ');
select test.ok(exists (select 1 from private.banned_terms where term = '나쁜말'), '금칙어 정리해서 저장');
select test.throws($$select private.mod_add_banned_term('x')$$, 'invalid_input', '금칙어 1글자');
select test.login('m1');
select test.throws($$select public.create_team('나쁜 말 팀')$$, 'text_not_allowed', '새 금칙어 바로 적용');
-- 보호자 동의 철회: 자녀와 그 파일 목록
select test.admin();
insert into storage.objects (bucket_id, name, owner, metadata)
values ('recordings', test.uid('mkid')::text || '/a.m4a', test.uid('mkid'), '{"size":1,"mimetype":"audio/mp4"}');
select test.eq((select string_agg(child_id::text || ':' || array_to_string(files, ';'), ',')
                from private.mod_withdraw_consent('PARENT-mkid@example.com ')),
               test.uid('mkid')::text || ':' || test.uid('mkid')::text || '/a.m4a', 'mod_withdraw_consent');
select test.ok((select withdrawn_at is not null from private.guardian_consents where child_id = test.uid('mkid')), '동의 철회됨');
select test.login('m1');
select test.ok(not test.feed_has(:'k2_p'), '철회 뒤 아이 글 안 보임');

-- 10) pg_net 이 없어도 신고 insert 성공 (알림 트리거는 조용히 넘어감)
select test.admin();
select test.ok(not exists (select 1 from pg_extension where extname = 'pg_net'), '가짜에는 pg_net 없음');
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('m1'), test.uid('ma'), 'other');
-- net.http_post 가 있는데 실패해도 신고는 저장 (가짜 net 함수가 에러를 던짐)
create schema net;
create function net.http_post(url text, body jsonb) returns bigint language plpgsql as $$ begin raise exception 'boom'; end $$;
create schema vault;
create view vault.decrypted_secrets as select 'report_webhook_url'::text as name, 'https://example.invalid'::text as decrypted_secret;
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('m2'), test.uid('ma'), 'other');
select test.eq((select count(*)::int from public.reports where kind = 'user' and reason = 'other'), 2, '알림 실패해도 신고 저장');
-- 알림 내용에는 제목·닉네임이 없음 (사유만)
create table net.sent (body jsonb);
create or replace function net.http_post(url text, body jsonb) returns bigint language plpgsql as $$
begin insert into net.sent values (body); return 1; end $$;
insert into public.reports (kind, reporter_id, post_id, post_title, target_user_id, reason)
values ('post', test.uid('m4'), :'k2_p', '비밀 제목', test.uid('mkid'), 'violence');
select test.eq((select body ->> 'content' from net.sent), '새 신고 · 사유 violence · 대시보드 확인', '알림 본문에 개인정보 없음');
rollback;
