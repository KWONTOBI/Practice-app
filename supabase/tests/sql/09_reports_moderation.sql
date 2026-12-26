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
select test.eq(private.send_operator_alert('x'), null::bigint, 'pg_net 없으면 null');
select test.eq(private.remind_open_reports(), null::bigint, 'pg_net 없으면 다시 알림도 null');
-- net.http_post 가 있는데 실패해도 신고는 저장 (가짜 net 함수가 에러를 던짐)
--   인자 이름은 진짜 pg_net 과 같게 (https://supabase.com/docs/guides/database/extensions/pg_net)
create schema net;
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 2000)
returns bigint language plpgsql as $$ begin raise exception 'boom'; end $$;
create schema vault;
create table vault.box (name text, decrypted_secret text);
create view vault.decrypted_secrets as select name, decrypted_secret from vault.box;
insert into vault.box values ('report_webhook_url', 'https://example.invalid/hook');
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('m2'), test.uid('ma'), 'other');
select test.eq((select count(*)::int from public.reports where kind = 'user' and reason = 'other'), 2, '알림 실패해도 신고 저장');
select test.eq(private.send_operator_alert('x'), null::bigint, '보내기가 실패하면 null (에러 아님)');
-- 알림 내용에는 제목·닉네임·번호가 없음 (종류와 사유만)
create table net.sent (n bigint generated always as identity, url text, body jsonb, ms int, h jsonb);
update public.reports set created_at = created_at - interval '1 hour';      -- 위에서 만든 신고는 '최근 10분'에 안 들어가게
create or replace function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                                         headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 2000)
returns bigint language plpgsql as $$
declare v bigint;
begin insert into net.sent (url, body, ms, h) values (url, body, timeout_milliseconds, headers) returning n into v; return v; end $$;
insert into public.reports (kind, reporter_id, post_id, post_title, target_user_id, target_nickname, reason)
values ('post', test.uid('m4'), :'k2_p', '비밀 제목', test.uid('mkid'), '비밀닉', 'violence');
select test.eq((select body ->> 'content' from net.sent),
               E'📮 **새 신고** · 글 · 폭력·위협\n24시간 안에 확인해 주세요 → SQL Editor: `select * from private.mod_open_reports;`', '알림 본문에 개인정보 없음');
select test.eq((select url || ' ' || ms from net.sent), 'https://example.invalid/hook 5000', '보내는 곳과 기다리는 시간');
select test.ok((select h ->> 'Content-Type' = 'application/json' and h ->> 'User-Agent' ~ '^DiscordBot \(https://[^ ]+, [0-9.]+\)$' from net.sent), 'Discord 가 정한 머리글');
truncate net.sent;
insert into public.reports (kind, reporter_id, post_title, target_user_id, reason) values ('avatar', test.uid('m4'), '🐦', test.uid('ma'), 'child_safety');
select test.ok((select body ->> 'content' from net.sent) like '🚨 **급한 신고** · 프로필 이모지·사진 · 어린이 안전 위협%지금 바로%', '어린이 안전은 급한 알림');
-- 사유 9개가 전부 이름을 가짐 ('기타' 는 other 하나뿐)
truncate net.sent;
do $$
declare x text;
begin
  foreach x in array array['spam', 'abuse', 'hate', 'sexual', 'violence', 'privacy', 'copyright', 'child_safety', 'other'] loop
    update public.reports set created_at = created_at - interval '1 hour';
    insert into public.reports (kind, target_user_id, reason) values ('user', test.uid('ma'), x);
  end loop;
end $$;
select test.eq((select count(distinct split_part(split_part(body ->> 'content', E'\n', 1), ' · ', 3))::int from net.sent), 9, '사유 이름 9가지');
-- 한꺼번에 몰리면 하나씩은 5번까지, 6번째는 한 줄로 묶고 그 뒤로는 조용히. 어린이 안전은 따로 셈
truncate net.sent;
update public.reports set created_at = created_at - interval '1 hour';
do $$
begin
  for i in 1..9 loop
    insert into public.reports (kind, target_user_id, reason) values ('user', test.uid('ma'), 'spam');
  end loop;
end $$;
select test.eq((select count(*)::int from net.sent), 6, '몰린 신고 9건 → 알림 6번');
select test.eq((select count(*)::int from net.sent where body ->> 'content' like '📮 **신고가 한꺼번에 많이%mod_open_reports%'), 1, '묶음 알림은 한 번');
insert into public.reports (kind, target_user_id, reason) values ('user', test.uid('ma'), 'child_safety');
select test.ok((select body ->> 'content' from net.sent order by n desc limit 1) like '🚨 **급한 신고** · 사람%', '다른 신고가 몰려도 어린이 안전은 바로');
truncate net.sent;
do $$
begin
  for i in 1..9 loop
    insert into public.reports (kind, target_user_id, reason) values ('user', test.uid('ma'), 'child_safety');
  end loop;
end $$;
select test.eq((select count(*)::int from net.sent), 5, '어린이 안전도 몰리면 묶음까지만');
select test.ok((select body ->> 'content' from net.sent order by n desc limit 1) like '🚨 **급한 신고(어린이 안전)가 한꺼번에 많이%', '어린이 안전 묶음 알림');
truncate net.sent;
update public.reports set created_at = created_at - interval '11 minutes';
insert into public.reports (kind, target_user_id, reason) values ('user', test.uid('ma'), 'spam');
select test.ok((select body ->> 'content' from net.sent) like '📮 **새 신고** · 사람%', '10분이 지나면 다시 하나씩');
-- 주소에 딸려 온 빈칸·줄바꿈은 떼고, https 가 아니거나 비어 있으면 안 보냄
truncate net.sent;
update vault.box set decrypted_secret = E'  https://example.invalid/hook\r\n';
select test.ok(private.send_operator_alert('x') is not null, '빈칸 섞인 주소도 보냄');
select test.eq((select url from net.sent), 'https://example.invalid/hook', '빈칸 뗀 주소');
update vault.box set decrypted_secret = 'http://example.invalid/hook';
select test.eq(private.send_operator_alert('x'), null::bigint, 'http 는 안 보냄');
update vault.box set decrypted_secret = '';
select test.eq(private.send_operator_alert('x'), null::bigint, '빈 주소는 안 보냄');
delete from vault.box;
select test.eq(private.send_operator_alert('x'), null::bigint, '주소가 없으면 안 보냄');
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('m3'), test.uid('ma'), 'other');
select test.eq((select count(*)::int from net.sent), 1, '주소가 없어도 신고는 저장, 알림은 없음');
insert into vault.box values ('report_webhook_url', 'https://example.invalid/hook');

-- 11) 아직 확인 안 한 신고 다시 알림: 개수 = 목록의 줄 수, 24시간이 지나면 경고, 없으면 조용함
truncate net.sent;
update public.reports set created_at = now() - interval '5 hours 10 minutes' where status = 'open';
select test.ok(private.remind_open_reports() is not null, '다시 알림 보냄');
select test.eq((select body ->> 'content' from net.sent),
               '🚨 **어린이 안전 신고 ' || (select count(*) from private.mod_open_reports where 'child_safety' = any (reasons))
               || E'건 포함** · 지금 바로 확인해 주세요\n⏰ **아직 확인 안 한 신고 ' || (select count(*) from private.mod_open_reports)
               || '건** · 가장 오래된 것은 5시간 전 → SQL Editor: `select * from private.mod_open_reports;`', '어린이 안전이 섞인 다시 알림');
truncate net.sent;
update public.reports set created_at = now() - interval '26 hours' where status = 'open';
select private.remind_open_reports();
select test.ok((select body ->> 'content' from net.sent) like '🚨%26시간 전%⚠️ 약속한 24시간이 지났어요%', '24시간이 지나면 경고 (급한 표시도 그대로)');
truncate net.sent;
update public.reports set created_at = now(), reason = case when reason = 'child_safety' then 'other' else reason end where status = 'open';
select private.remind_open_reports();
select test.eq((select body ->> 'content' from net.sent),
               '⏰ **아직 확인 안 한 신고 ' || (select count(*) from private.mod_open_reports)
               || E'건** · 가장 오래된 것은 방금\n24시간 안에 확인해 주세요 → SQL Editor: `select * from private.mod_open_reports;`', '방금 들어온 보통 신고');

-- 12) 신고 닫기: 숨기거나 지울 것이 없는 줄만 (사람 신고, 지운 글, 바뀐 이모지·사진)
select test.ok((select count(*) from public.reports where kind = 'user' and status = 'open' and target_user_id = test.uid('ma')) > 1, '사람 신고 여러 건');
select count(*)::int as n from public.reports where kind = 'user' and status = 'open' and target_user_id = test.uid('ma') \gset u_
select test.eq(private.mod_close_report((select report_id from private.mod_open_reports where kind = 'user' and target_user_id = test.uid('ma')), false),
               :u_n, '묶인 신고가 같이 닫힘');
select test.eq((select count(*)::int from public.reports where kind = 'user' and target_user_id = test.uid('ma') and status = 'open'), 0, '사람 신고 다 닫힘');
select test.eq((select string_agg(distinct status, ',') from public.reports where kind = 'user' and target_user_id = test.uid('ma') and resolved_at = now()),
               'dismissed', '문제없음 = dismissed');
-- 목록을 본 뒤에 새로 들어온 신고는 안 닫힘 (읽지 않은 어린이 안전 신고가 같이 사라지지 않게)
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('m1'), test.uid('ma'), 'spam');
select report_id as seen from private.mod_open_reports where kind = 'user' and target_user_id = test.uid('ma') \gset
insert into public.reports (kind, reporter_id, target_user_id, reason) values ('user', test.uid('m2'), test.uid('ma'), 'child_safety');
select test.eq(private.mod_close_report(:seen, false), 1, '본 신고만 닫힘');
select test.eq((select reasons::text from private.mod_open_reports where kind = 'user' and target_user_id = test.uid('ma')), '{child_safety}', '새 신고는 목록에 남음');
select private.mod_close_report((select report_id from private.mod_open_reports where kind = 'user' and target_user_id = test.uid('ma')), true);
-- 지운 글의 신고: 같은 글쓴이의 다른 신고는 그대로
select test.eq(private.mod_close_report((select report_id from private.mod_open_reports where kind = 'post' and post_id is null and title = '빠른 글'
                                         and target_user_id = test.uid('ma') order by report_id limit 1), true) > 0, true, '지운 글 신고 닫기');
select test.eq((select status from public.reports where post_id is null and post_title = '빠른 글' and reporter_id = test.uid('m3') and kind = 'post'),
               'actioned', '조치함 = actioned');
select test.ok(exists (select 1 from private.mod_open_reports where kind = 'avatar' and target_user_id = test.uid('ma')), '이모지 신고는 그대로');
-- 아직 있는 글·이모지는 거절 (숨기기 함수로 가라고 알려 줌)
select test.throws(format('select private.mod_close_report(%s, false)', (select report_id from private.mod_open_reports where post_id = :'k2_p')),
                   'P0001', '아직 있는 글');
insert into public.avatars (user_id, emoji, audience, set_at) values (test.uid('ma'), '🐦', 'all', now() - interval '1 hour');
select test.throws(format('select private.mod_close_report(%s, false)', (select report_id from private.mod_open_reports where kind = 'avatar')), 'P0001', '아직 있는 이모지');
update public.avatars set emoji = '🎸', set_at = now() + interval '1 second' where user_id = test.uid('ma');       -- 신고 뒤에 바꿈
select test.eq(private.mod_close_report((select report_id from private.mod_open_reports where kind = 'avatar'), true), 1, '바뀐 이모지 신고 닫기');
select test.ok((select hidden_at is null and not review_locked from public.avatars where user_id = test.uid('ma')), '새 이모지는 건드리지 않음');
-- 신고로 자동 숨김된 뒤 바꾼 이모지: 닫기만 하면 새 이모지가 계속 안 보이므로 거절 → mod_hide_avatar 로 풀면 신고도 같이 닫힘
insert into public.reports (kind, reporter_id, post_title, target_user_id, reason)
select 'avatar', test.uid(x), '🎸', test.uid('ma'), 'spam' from unnest(array['m1', 'm2', 'm4']) x;
update public.avatars set emoji = '🎻', set_at = now() + interval '2 seconds', hidden_at = now(), hidden_reason = 'reports' where user_id = test.uid('ma');
select test.throws(format('select private.mod_close_report(%s, false)', (select report_id from private.mod_open_reports where kind = 'avatar')), 'P0001', '숨겨진 채 바뀐 이모지');
select private.mod_hide_avatar(test.uid('ma'), false);
select test.ok((select hidden_at is null from public.avatars where user_id = test.uid('ma')), '다시 보이기');
select test.eq((select count(*)::int from private.mod_open_reports where kind = 'avatar'), 0, '신고도 같이 닫힘');
select test.throws('select private.mod_close_report(-1, true)', 'not_found', '없는 신고');
select test.throws('select private.mod_close_report(1, null)', 'invalid_input', '조치 여부 없음');
-- 다 처리하면 다시 알림도 조용함
select private.mod_hide_post(:'k2_p', false);
update public.reports set status = 'dismissed' where status = 'open';
truncate net.sent;
select test.eq(private.remind_open_reports(), null::bigint, '열린 신고 없음 → null');
select test.eq((select count(*)::int from net.sent), 0, '열린 신고 없음 → 안 보냄');
-- 앱 사용자는 못 부름
select test.login('m1');
select test.throws($$select private.send_operator_alert('x')$$, '42501', 'send_operator_alert');
select test.throws('select private.remind_open_reports()', '42501', 'remind_open_reports');
select test.throws('select private.mod_close_report(1, true)', '42501', 'mod_close_report');
rollback;
