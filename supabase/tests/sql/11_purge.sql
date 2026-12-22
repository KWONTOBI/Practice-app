-- 11 매일 정리 (purge_all): 낡은 초안·만료 토큰·오래된 횟수 기록·버려진 계정·오래된 신고·로그인 기록
begin;
select test.admin();
select test.member('pa');
select test.member('pb');

-- 초안: 25시간 전(지움), 1시간 전(남김), ready 이지만 오래됨(남김)
select test.ready_post('pa') as p \gset old_draft_
update public.posts set status = 'uploading', published_at = null, audio_mime = null, audio_bytes = null,
                        created_at = now() - interval '25 hours' where id = :'old_draft_p';
select test.ready_post('pa') as p \gset new_draft_
update public.posts set status = 'uploading', published_at = null, audio_mime = null, audio_bytes = null,
                        created_at = now() - interval '1 hour' where id = :'new_draft_p';
select test.ready_post('pa') as p \gset old_ready_
update public.posts set created_at = now() - interval '30 days' where id = :'old_ready_p';
-- 올라간 파일은 지우지 않음 (운영 뷰로 찾음)
insert into storage.objects (bucket_id, name, owner, metadata)
select 'recordings', audio_path, test.uid('pa'), '{"size":1}' from public.posts where id = :'old_draft_p';

-- 보호자 토큰: 만료(지움), 살아 있음(남김)
insert into private.guardian_tokens (token_hash, guardian_id, guardian_email_hash, guardian_email_masked,
                                     minor_until, consent_version, expires_at)
values (extensions.digest('old', 'sha256'), gen_random_uuid(), 'h', 'm', current_date + 10, 'guardian-1', now() - interval '1 second'),
       (extensions.digest('new', 'sha256'), gen_random_uuid(), 'h', 'm', current_date + 10, 'guardian-1', now() + interval '20 minutes');

-- 횟수 기록: 3일 전(지움), 1일 전(남김)
insert into private.rate_events (user_id, action, at) values
  (test.uid('pa'), 'post', now() - interval '3 days'),
  (test.uid('pa'), 'post', now() - interval '1 day');

-- 계정
insert into auth.users (id, email, created_at, raw_user_meta_data) values
  (test.uid('u_old'), 'u_old@example.com', now() - interval '8 days', '{}'),              -- 지움: 8일 된 미가입
  (test.uid('u_young'), 'u_young@example.com', now() - interval '6 days', '{}'),          -- 남김: 6일
  (test.uid('g_old'), 'g_old@example.com', now() - interval '2 days', '{"guardian_only": true}'),   -- 지움: 2일 된 보호자 임시
  (test.uid('g_young'), 'g_young@example.com', now() - interval '12 hours', '{"guardian_only": true}'), -- 남김: 12시간
  (test.uid('p10'), 'p10@example.com', now() - interval '400 days', '{}'),                -- 남김: 1.0 프로필 회원
  (test.uid('m_only'), 'm_only@example.com', now() - interval '30 days', '{}');           -- 남김: 가입만 하고 프로필 없음
-- 1.0 때 만든 프로필 (가입 정보 없음): 트리거를 잠깐 끄고 넣어 흉내
set local session_replication_role = replica;
insert into public.profiles (id, nickname, instrument) values (test.uid('p10'), 'old_user', '피아노');
set local session_replication_role = origin;
insert into private.member_status (user_id, terms_version) values (test.uid('m_only'), '1.1');
update auth.users set created_at = now() - interval '9 days' where id = test.uid('pb');   -- 오래됐지만 회원이라 남김

-- 신고: 대상이 1년 전에 탈퇴(지움), 30일 전에 탈퇴(남김), 1년 전에 처리(지움), 열린 채 1년(남김), 10일 전에 처리(남김)
insert into public.reports (kind, reporter_id, target_user_id, target_nickname, target_deleted_at, reason, status, created_at, resolved_at) values
  ('user', test.uid('pb'), null, 'gone_old', now() - interval '400 days', 'spam', 'open', now() - interval '500 days', null),
  ('user', test.uid('pb'), null, 'gone_new', now() - interval '30 days', 'child_safety', 'open', now() - interval '500 days', null),
  ('user', test.uid('pb'), test.uid('pa'), 'pa', null, 'spam', 'dismissed', now() - interval '500 days', now() - interval '400 days'),
  ('user', test.uid('pb'), test.uid('pa'), 'pa', null, 'abuse', 'open', now() - interval '400 days', null),
  ('user', test.uid('pb'), test.uid('pa'), 'pa', null, 'hate', 'actioned', now() - interval '400 days', now() - interval '10 days');

-- 로그인 기록: 100일 전(지움), 지운 계정 것(지움: 이번 정리에서 지운 u_old 도), 회원 것(남김), actor_id 없음·모양이 다름(남김)
insert into auth.audit_log_entries (payload, created_at) values
  (json_build_object('actor_id', test.uid('pa'), 'actor_username', 'pa@example.com'), now() - interval '100 days'),
  (json_build_object('actor_id', gen_random_uuid(), 'actor_username', 'gone@example.com'), now() - interval '1 day'),
  (json_build_object('actor_id', test.uid('u_old'), 'actor_username', 'u_old@example.com'), now() - interval '1 day'),
  (json_build_object('actor_id', test.uid('pa'), 'actor_username', 'pa@example.com'), now() - interval '1 day'),
  ('{"action": "x"}'::json, now() - interval '1 day'),
  ('{"actor_id": "not-a-uuid"}'::json, now() - interval '1 day');

select private.purge_all() as r \gset
select test.eq(:'r'::jsonb, '{"drafts": 1, "guardian_tokens": 1, "rate_events": 1, "users": 2, "reports": 2, "audit_logs": 3}'::jsonb,
               'purge_all 결과');
select test.eq((select string_agg(coalesce(target_nickname, '-') || ':' || status, ',' order by id) from public.reports
                where reporter_id = test.uid('pb')), 'gone_new:open,pa:open,pa:actioned', '남은 신고');
select test.eq((select count(*)::int from auth.audit_log_entries), 3, '남은 로그인 기록 3줄');
select test.ok(not exists (select 1 from auth.audit_log_entries where payload ->> 'actor_id' = test.uid('u_old')::text),
               '이번에 지운 계정의 로그인 기록도 지움');

select test.ok(not exists (select 1 from public.posts where id = :'old_draft_p'), '낡은 초안 지움');
select test.ok(exists (select 1 from public.posts where id = :'new_draft_p'), '새 초안 남김');
select test.ok(exists (select 1 from public.posts where id = :'old_ready_p'), '오래된 ready 글 남김');
select test.ok(exists (select 1 from storage.objects where owner = test.uid('pa')), '초안 파일 줄은 그대로');
select test.eq((select count(*)::int from private.guardian_tokens), 1, '살아 있는 토큰만');
select test.ok(exists (select 1 from private.guardian_tokens where token_hash = extensions.digest('new', 'sha256')), '새 토큰 남김');
select test.eq((select count(*)::int from private.rate_events where user_id = test.uid('pa')), 1, '최근 횟수 기록만');
select test.ok(not exists (select 1 from auth.users where id = test.uid('u_old')), '8일 된 미가입 지움');
select test.ok(exists (select 1 from auth.users where id = test.uid('u_young')), '6일 된 미가입 남김');
select test.ok(not exists (select 1 from auth.users where id = test.uid('g_old')), '2일 된 보호자 임시 지움');
select test.ok(exists (select 1 from auth.users where id = test.uid('g_young')), '12시간 된 보호자 임시 남김');
select test.ok(exists (select 1 from auth.users where id = test.uid('p10')), '프로필 있는 1.0 회원 남김');
select test.ok(exists (select 1 from auth.users where id = test.uid('m_only')), '가입만 한 회원 남김');
select test.ok(exists (select 1 from auth.users where id = test.uid('pb')), '오래된 회원 남김');
select test.ok(exists (select 1 from auth.users where id = test.uid('pa')), '회원 남김');

-- 두 번째 실행은 지울 게 없음
select test.eq(private.purge_all(), '{"drafts": 0, "guardian_tokens": 0, "rate_events": 0, "users": 0, "reports": 0, "audit_logs": 0}'::jsonb,
               '두 번째 purge_all');
-- 로그인 기록 표가 없거나 지우다 실패해도 나머지 정리는 됨 (audit_logs 는 null)
alter table auth.audit_log_entries rename to audit_log_entries_x;
select test.eq(private.purge_all() -> 'audit_logs', 'null'::jsonb, '로그인 기록 표 없음 → null');
alter table auth.audit_log_entries_x rename to audit_log_entries;
create function test.no_delete() returns trigger language plpgsql as $f$ begin raise exception 'permission denied'; end $f$;
create trigger no_delete before delete on auth.audit_log_entries for each row execute function test.no_delete();
insert into auth.audit_log_entries (payload, created_at) values ('{}'::json, now() - interval '100 days');
insert into private.rate_events (user_id, action, at) values (test.uid('pa'), 'post', now() - interval '3 days');
select test.eq(private.purge_all(), '{"drafts": 0, "guardian_tokens": 0, "rate_events": 1, "users": 0, "reports": 0, "audit_logs": null}'::jsonb,
               '로그인 기록 지우기 실패 → null, 나머지는 됨');
drop trigger no_delete on auth.audit_log_entries;

-- 1.0 프로필 회원은 프로필을 고치려면 먼저 가입해야 함 (트리거)
select test.login('p10');
select test.throws($$update public.profiles set instrument = '드럼' where id = auth.uid()$$, 'not_registered', '1.0 회원 프로필 고치기');
select test.eq((select nickname from public.profiles where id = auth.uid()), 'old_user', '1.0 회원도 내 프로필은 봄');
select public.register_member('1.1');
update public.profiles set instrument = '드럼' where id = auth.uid();
select test.eq((public.my_sharing_status() ->> 'has_profile')::boolean, true, '가입 뒤 has_profile');
rollback;
