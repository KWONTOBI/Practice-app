-- 01 목록 검사: RLS, 권한, 함수 위생, 저장소 정책
begin;
select test.admin();

-- 1) public·private 의 모든 표에 RLS
select test.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p') and not c.relrowsecurity),
  'public·private 의 모든 표에 RLS');

-- 2) anon: public·private 표(뷰·시퀀스 포함)에 아무 권한 없음
select test.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as pr(p)
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
    and has_table_privilege('anon', c.oid, pr.p)),
  'anon 은 public·private 표 권한 없음');
select test.ok(not exists (
  select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind = 'S'
    and (has_sequence_privilege('anon', c.oid, 'USAGE') or has_sequence_privilege('authenticated', c.oid, 'USAGE'))),
  'anon·authenticated 는 시퀀스 권한 없음');

-- 3) anon: public·private 함수 실행 없음
select test.ok(not exists (
  select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and has_function_privilege('anon', p.oid, 'EXECUTE')),
  'anon 은 public·private 함수 실행 불가');

-- 4) authenticated 가 실행할 수 있는 public 함수 = 허용 목록 39개 정확히 (touch_updated_at 등 그 밖은 없음)
create temp table want_public (sig text primary key) on commit drop;
insert into want_public values
  ('register_member(text,text)'), ('accept_terms(text)'), ('create_guardian_consent(text,text)'),
  ('my_sharing_status()'),
  ('create_post(text,text,text,jsonb,text,date,text,uuid,text,integer,boolean)'), ('finish_post(uuid)'),
  ('my_post_for_goal(text)'),
  ('update_post_audience(uuid,text,uuid)'), ('delete_post(uuid)'), ('my_orphan_files()'),
  ('get_feed(text,uuid,text,uuid,integer)'), ('my_post_stats(uuid[])'), ('set_reaction(uuid,text)'),
  ('my_reaction_stats()'), ('send_friend_request(text)'), ('respond_friend_request(uuid,boolean)'),
  ('cancel_friend_request(uuid)'), ('remove_friend(uuid)'), ('list_friends()'), ('create_team(text)'),
  ('join_team(text)'), ('leave_team(uuid)'), ('remove_team_member(uuid,uuid)'), ('rotate_team_code(uuid)'),
  ('delete_team(uuid)'), ('list_my_teams()'), ('list_team_members(uuid)'), ('block_user(uuid)'),
  ('unblock_user(uuid)'), ('list_blocked()'), ('report_post(uuid,text)'), ('report_user(uuid,text)'),
  ('start_avatar_photo()'), ('set_avatar(text,text,text)'), ('clear_avatar()'), ('my_avatar()'),
  ('get_avatars(uuid[])'), ('report_avatar(uuid,text)'),
  ('delete_my_account()');
select test.eq((select count(*) from want_public)::int, 39, '허용 목록은 39개');

create temp table got_public on commit drop as
select p.proname || '(' || coalesce((select string_agg(format_type(t, null), ',' order by i)
                                     from unnest(p.proargtypes::oid[]) with ordinality as a(t, i)), '') || ')' as sig
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'EXECUTE');

select test.eq((select string_agg(sig, ', ' order by sig) from (select sig from got_public except select sig from want_public) x),
               null::text, 'authenticated 가 허용 목록 밖 public 함수를 실행할 수 있음');
select test.eq((select string_agg(sig, ', ' order by sig) from (select sig from want_public except select sig from got_public) x),
               null::text, '허용 목록 함수 중 authenticated 가 실행 못 하는 것');
select test.ok(not has_function_privilege('authenticated', 'public.touch_updated_at()', 'EXECUTE'),
               'touch_updated_at 실행 불가');

-- 5) private 함수 중 authenticated 실행 = 저장소 정책이 부르는 4개만
select test.eq((select string_agg(p.oid::regprocedure::text, ', ' order by p.oid::regprocedure::text)
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'private' and has_function_privilege('authenticated', p.oid, 'EXECUTE')),
               'private.can_attach_audio(text), private.can_attach_avatar(text), private.can_view_audio(text), private.can_view_avatar_file(text)',
               'private 함수 실행 권한은 4개만');

-- 6) 트리거 함수: public 에는 1.0 의 touch_updated_at 하나뿐, 1.1 것은 전부 private
select test.eq((select string_agg(p.proname, ',' order by p.proname)
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'public' and p.prorettype = 'trigger'::regtype),
               'touch_updated_at', 'public 트리거 함수는 touch_updated_at 하나');
select test.eq((select string_agg(p.proname, ',' order by p.proname)
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname = 'private' and p.prorettype = 'trigger'::regtype),
               'notify_new_report,on_auth_user_delete,profiles_guard,reactions_guard',
               'private 트리거 함수 4개');
select test.ok((select count(*) from pg_trigger t
                where t.tgrelid = 'auth.users'::regclass and t.tgname = 'on_auth_user_delete' and not t.tgisinternal) = 1,
               'auth.users 삭제 트리거 있음');
select test.ok((select count(*) from pg_trigger t
                where t.tgrelid = 'public.reactions'::regclass and t.tgname = 'reactions_guard') = 1,
               'reactions 트리거 있음');
select test.ok((select count(*) from pg_trigger t
                where t.tgrelid = 'public.reports'::regclass and t.tgname = 'notify_new_report') = 1,
               'reports 알림 트리거 있음');

-- 7) security definer 함수는 전부 search_path="" (public·private 의 모든 함수에 search_path 고정)
select test.eq((select string_agg(p.oid::regprocedure::text, ', ')
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private') and p.prosecdef
                  and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))),
               null::text, 'security definer 인데 search_path="" 아님');
select test.eq((select string_agg(p.oid::regprocedure::text, ', ')
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private')
                  and not ('search_path=""' = any (coalesce(p.proconfig, '{}')))),
               null::text, 'search_path 고정 안 된 함수');
-- 공개 RPC 는 전부 security definer
select test.eq((select string_agg(w.sig, ', ')
                from want_public w
                join pg_proc p on p.oid = ('public.' || w.sig)::regprocedure
                where not p.prosecdef),
               null::text, 'security definer 가 아닌 공개 RPC');

-- 8) storage.objects 정책 = 정확히 6개 (UPDATE 정책 없음)
select test.eq((select string_agg(policyname || ':' || cmd, ',' order by policyname)
                from pg_policies where schemaname = 'storage' and tablename = 'objects'),
               'avatars_delete:DELETE,avatars_insert:INSERT,avatars_select:SELECT,'
               'recordings_delete:DELETE,recordings_insert:INSERT,recordings_select:SELECT',
               'storage.objects 정책 6개');
select test.ok((select public = false and file_size_limit = 16777216
                       and allowed_mime_types = array['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/webm']
                from storage.buckets where id = 'recordings'), 'recordings 버킷 비공개·16MiB·mime');
select test.ok((select public = false and file_size_limit = 204800 and allowed_mime_types = array['image/jpeg']
                from storage.buckets where id = 'avatars'), 'avatars 버킷 비공개·200KB·JPEG');

-- 9) 1.1 표: authenticated 에 SELECT·INSERT·UPDATE·DELETE 없음, 정책도 없음
select test.ok(not exists (
  select 1 from unnest(array['public.friend_requests', 'public.friendships', 'public.blocks', 'public.teams',
                             'public.team_members', 'public.posts', 'public.reactions', 'public.reports', 'public.avatars',
                             'private.settings', 'private.member_status', 'private.guardian_tokens',
                             'private.guardian_consents', 'private.rate_events', 'private.banned_terms']) as t(tbl)
  cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as pr(p)
  where has_table_privilege('authenticated', t.tbl::regclass, pr.p)),
  'authenticated 는 1.1 표 권한 없음');
select test.ok(not exists (select 1 from pg_policies where schemaname in ('public', 'private') and tablename <> 'profiles'),
               '1.1 표에는 정책 없음');
-- profiles 는 select·insert·update 만
select test.ok(has_table_privilege('authenticated', 'public.profiles', 'SELECT')
               and has_table_privilege('authenticated', 'public.profiles', 'INSERT')
               and has_table_privilege('authenticated', 'public.profiles', 'UPDATE')
               and not has_table_privilege('authenticated', 'public.profiles', 'DELETE'),
               'profiles 권한은 select·insert·update');
-- private 스키마: authenticated 는 usage 만, anon 은 아무것도
select test.ok(not has_schema_privilege('anon', 'private', 'USAGE'), 'anon 은 private 스키마 못 씀');
select test.ok(not has_schema_privilege('authenticated', 'private', 'CREATE'), 'authenticated 는 private 에 못 만듦');

-- 10) 실제로 해 보기: 표를 직접 읽거나 쓰면 42501
select test.member('cat_a');
select test.login('cat_a');
select test.throws('select * from public.posts', '42501', 'posts 직접 SELECT');
select test.throws($$insert into public.reactions (post_id, user_id, post_author_id, kind)
                     values (gen_random_uuid(), auth.uid(), gen_random_uuid(), 'like')$$, '42501', 'reactions 직접 INSERT');
select test.throws('select * from private.member_status', '42501', 'member_status 직접 SELECT');
select test.throws('select private.setting(''terms_version'')', '42501', 'private 도우미 직접 실행');
select test.throws('select * from public.teams', '42501', 'teams 직접 SELECT');
select test.throws('delete from public.friendships', '42501', 'friendships 직접 DELETE');
select test.throws('update public.reports set status = ''dismissed''', '42501', 'reports 직접 UPDATE');
select test.throws('select * from public.avatars', '42501', 'avatars 직접 SELECT');

-- 11) authenticated 는 public 에 표를 못 만듦
select test.throws('create table public.evil (x int)', '42501', 'authenticated create table');
select test.anon();
select test.throws('create table public.evil (x int)', '42501', 'anon create table');
select test.throws('select public.get_feed(''all'')', '42501', 'anon 은 RPC 실행 불가');
select test.throws('select * from public.profiles', '42501', 'anon 은 profiles 못 읽음');

-- 12) 에러 코드 30개는 모두 마이그레이션 어딘가에서 쓰임 (B 의 SERVER_ERROR_CODES 와 같은 목록)
select test.admin();
select test.eq((select string_agg(c, ', ') from unnest(array[
  'not_signed_in', 'not_registered', 'already_registered', 'terms_outdated', 'no_profile', 'suspended',
  'consent_withdrawn', 'consent_invalid', 'guardian_same_email', 'guardian_is_minor', 'not_minor',
  'invalid_input', 'text_not_allowed', 'rate_limited', 'not_found', 'own_post', 'dislike_not_allowed',
  'dislike_author_limit', 'already_shared', 'too_many_posts', 'upload_missing', 'upload_invalid',
  'minor_public_not_allowed', 'team_required', 'not_team_member', 'not_team_owner', 'too_many_teams',
  'minors_closed', 'app_outdated', 'minor_photo_not_allowed']) as c
  where not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname in ('public', 'private') and p.prosrc like '%raise exception ''' || c || '''%')),
  null::text, '함수 본문에서 안 쓰인 에러 코드');

-- 13) 실시간 발행에 1.1 표 없음 (가짜에는 발행이 없지만, 있으면 검사)
select test.ok(not exists (select 1 from pg_publication_tables where schemaname in ('public', 'private')),
               '발행(realtime)에 표 없음');
rollback;
