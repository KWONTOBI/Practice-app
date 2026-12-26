-- 1.1 공유 서버 점검표 (읽기만 해요. 아무것도 바꾸지 않아서 몇 번을 실행해도 괜찮아요)
-- 쓰는 법: Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run → 아래에 ✅/❌ 표가 나와요
--   ✅ 좋음 · ❌ 고쳐야 함("할 일" 칸을 보기) · ℹ️ 알아 두기
-- 이메일·이름 같은 개인정보는 나오지 않아요 (개수만). 화면을 캡처해서 보여 줘도 괜찮아요.
-- 로그인 설정(이메일 확인 등)은 SQL 로 볼 수 없어서 `node supabase/check-app.mjs` 가 따로 확인해요.

-- ① 아직 없을 수도 있는 표는 여기서 조심해서 세어 둠 (없으면 '-')
do $$
declare
  r record;
  v text;
begin
  for r in select * from (values
    ('cron_job',   'cron.job',               'select string_agg(case when active then ''켜짐 '' else ''꺼짐 '' end || schedule, '', '') from cron.job where jobname = ''pp-purge-daily'''),
    ('cron_run',   'cron.job_run_details',   'select d.status || '' · '' || to_char(d.start_time at time zone ''Asia/Seoul'', ''MM-DD HH24:MI'') from cron.job_run_details d join cron.job j using (jobid) where j.jobname = ''pp-purge-daily'' order by d.start_time desc limit 1'),
    ('remind_job', 'cron.job',               'select string_agg(case when active then ''켜짐 '' else ''꺼짐 '' end || schedule, '', '') from cron.job where jobname = ''pp-remind-reports'''),
    ('alert_net',  'net._http_response',     'select ''켜짐'''),
    ('alert_url',  'vault.decrypted_secrets','select case when btrim(decrypted_secret, E'' \t\r\n'') ~ ''^https://([a-z]+\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$'' then ''맞음'' else ''이상함'' end from vault.decrypted_secrets where name = ''report_webhook_url'''),
    ('alert_last', 'net._http_response',     'select coalesce(status_code::text, case when timed_out then ''시간 초과'' else ''연결 실패'' end) || '' · '' || to_char(created at time zone ''Asia/Seoul'', ''MM-DD HH24:MI'') from net._http_response order by created desc limit 1'),
    ('alert_wait', 'net.http_request_queue', 'select count(*)::text from net.http_request_queue'),
    ('audit',      'auth.audit_log_entries', 'select count(*)::text from auth.audit_log_entries'),
    ('terms',      'private.settings',       'select string_agg(key || ''='' || value, '' · '' order by key) from private.settings'),
    ('banned',     'private.banned_terms',   'select count(*)::text from private.banned_terms b where coalesce(to_jsonb(b)->>''how'', ''loose'') not in (''allow'', ''off'')'),
    ('objects',    'storage.objects',        'select count(*)::text from storage.objects where bucket_id = ''recordings'''),
    ('meta',       'storage.objects',        'select count(*)::text from storage.objects where bucket_id = ''recordings'' and metadata ? ''size'' and metadata ? ''mimetype'''),
    ('unconfirmed','auth.users',             'select count(*)::text from auth.users where to_jsonb(users) ->> ''email_confirmed_at'' is null and to_jsonb(users) ? ''email_confirmed_at'' and created_at < now() - interval ''1 day'''),
    ('anonymous',  'auth.users',             'select count(*)::text from auth.users where to_jsonb(users) ->> ''is_anonymous'' = ''true''')
  ) as t(k, rel, q) loop
    v := '-';
    begin
      if to_regclass(r.rel) is not null then
        execute r.q into v;
        v := coalesce(v, '없음');
      end if;
    exception when others then
      v := '오류: ' || sqlerrm;
    end;
    perform set_config('ppcheck.' || r.k, v, false);
  end loop;
end $$;

-- ② 표로 보여 주기
with
c as (
  select current_setting('ppcheck.cron_job', true) as cron_job, current_setting('ppcheck.cron_run', true) as cron_run,
         current_setting('ppcheck.audit', true) as audit, current_setting('ppcheck.terms', true) as terms,
         current_setting('ppcheck.banned', true) as banned, current_setting('ppcheck.objects', true) as objects,
         current_setting('ppcheck.meta', true) as meta, current_setting('ppcheck.unconfirmed', true) as unconfirmed,
         current_setting('ppcheck.anonymous', true) as anonymous, current_setting('ppcheck.remind_job', true) as remind_job,
         current_setting('ppcheck.alert_net', true) as alert_net, current_setting('ppcheck.alert_url', true) as alert_url,
         current_setting('ppcheck.alert_last', true) as alert_last, current_setting('ppcheck.alert_wait', true) ~ '^[1-9]' as alert_wait
),
want_tables(t) as (
  select unnest(array['public.profiles', 'public.friend_requests', 'public.friendships', 'public.blocks', 'public.teams',
    'public.team_members', 'public.posts', 'public.reactions', 'public.reports', 'public.avatars', 'private.settings', 'private.member_status',
    'private.guardian_tokens', 'private.guardian_consents', 'private.rate_events', 'private.banned_terms'])
),
want_fns(f) as (   -- 앱이 부르는 서버 함수 39개 (300 파일 맨 끝의 목록과 같음)
  select unnest(array['register_member', 'accept_terms', 'create_guardian_consent', 'my_sharing_status', 'create_post',
    'finish_post', 'my_post_for_goal', 'update_post_audience', 'delete_post', 'my_orphan_files', 'get_feed', 'my_post_stats',
    'set_reaction', 'my_reaction_stats', 'send_friend_request', 'respond_friend_request', 'cancel_friend_request',
    'remove_friend', 'list_friends', 'create_team', 'join_team', 'leave_team', 'remove_team_member', 'rotate_team_code',
    'delete_team', 'list_my_teams', 'list_team_members', 'block_user', 'unblock_user', 'list_blocked', 'report_post',
    'report_user', 'start_avatar_photo', 'set_avatar', 'clear_avatar', 'my_avatar', 'get_avatars', 'report_avatar', 'delete_my_account'])
),
rels as (   -- 우리 앱 스키마의 표·뷰
  select c.oid, n.nspname || '.' || c.relname as t, c.relkind, c.relrowsecurity
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('public', 'private') and c.relkind in ('r', 'p', 'v', 'm')
),
fns as (    -- 우리 앱 스키마의 함수 (확장 기능이 만든 함수는 뺌)
  select p.oid, n.nspname as s, p.proname as f, p.proowner, p.prosrc,
         has_function_privilege('anon', p.oid, 'EXECUTE') as by_anon,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as by_user
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private')
    and p.prorettype <> 'event_trigger'::regtype   -- Supabase 가 넣는 rls_auto_enable 같은 것. 사람이 직접 부를 수 없음
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
),
privs as (  -- 앱 쪽 두 역할이 표에 직접 가진 권한
  select r.t, u.role, p.priv
  from rels r cross join unnest(array['anon', 'authenticated']) as u(role)
  cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) as p(priv)
  where has_table_privilege(u.role, r.oid, p.priv)
),
checks(no, item, state, now_value, todo) as (
  select 1, '서버 SQL: 표 16개', case when count(*) = 0 then 'ok' else 'bad' end,
         (16 - count(*)) || '개 있음', '없음: ' || string_agg(t, ', ') || ' → SQL 5개를 다시 붙여넣고 실행'
  from want_tables where to_regclass(t) is null
  union all
  select 2, '서버 SQL: 앱이 부르는 함수 39개', case when count(*) = 0 then 'ok' else 'bad' end,
         (39 - count(*)) || '개 있음', '없음: ' || string_agg(f, ', ') || ' → SQL 5개를 다시 붙여넣고 실행'
  from want_fns w where not exists (select 1 from fns where s = 'public' and fns.f = w.f and by_user)
  union all
  select 3, '회원 탈퇴 함수가 1.1 것', case when bool_or(prosrc like '%not_signed_in%') then 'ok' else 'bad' end,
         case when count(*) = 0 then '없음' when bool_or(prosrc like '%not_signed_in%') then '새 것' else '옛 것' end,
         '20261220000000_profiles.sql 이 빠졌어요 → SQL 5개를 다시 실행'
  from fns where s = 'public' and f = 'delete_my_account'
  union all
  select 10, '보안: 모든 표에 자물쇠(RLS)', case when count(*) = 0 then 'ok' else 'bad' end,
         case when count(*) = 0 then '모두 켜짐' else count(*) || '개 꺼짐' end, '꺼진 표: ' || string_agg(t, ', ')
  from rels where relkind in ('r', 'p') and not relrowsecurity
  union all
  select 11, '보안: 로그인 안 한 사람은 표를 못 봄', case when count(*) = 0 then 'ok' else 'bad' end,
         case when count(*) = 0 then '권한 없음' else count(*) || '개 열림' end, '열린 것: ' || string_agg(t || '(' || priv || ')', ', ')
  from privs where role = 'anon'
  union all
  select 12, '보안: 로그인 안 한 사람은 함수를 못 부름', case when count(*) = 0 then 'ok' else 'bad' end,
         case when count(*) = 0 then '권한 없음' else count(*) || '개 열림' end, '열린 것: ' || string_agg(s || '.' || f, ', ')
  from fns where by_anon
  union all
  select 13, '보안: 로그인한 사람도 내 프로필 말고는 함수로만', case when count(*) = 0 then 'ok' else 'bad' end,
         case when count(*) = 0 then '좋음' else count(*) || '개 열림' end, '열린 것: ' || string_agg(t || '(' || priv || ')', ', ')
  from privs where role = 'authenticated' and not (t = 'public.profiles' and priv in ('SELECT', 'INSERT', 'UPDATE'))
  union all
  select 14, '보안: 목록에 없는 함수가 열려 있지 않음', case when count(*) = 0 then 'ok' else 'bad' end,
         case when count(*) = 0 then '좋음' else count(*) || '개 열림' end, '열린 것: ' || string_agg(s || '.' || f, ', ')
  from fns where by_user and not (s = 'public' and f in (select w.f from want_fns w))
             and not (s = 'private' and f in ('can_view_audio', 'can_attach_audio', 'can_view_avatar_file', 'can_attach_avatar'))
  union all
  select 15, '보안: 실시간 방송에 우리 표가 없음', case when count(*) = 0 then 'ok' else 'bad' end,
         case when count(*) = 0 then '없음' else count(*) || '개 있음' end,
         'Database → Publications 에서 빼기: ' || string_agg(schemaname || '.' || tablename, ', ')
  from pg_publication_tables where pubname = 'supabase_realtime' and schemaname in ('public', 'private')
  union all
  select 20, '녹음 보관함(recordings)',
         case when bool_and(not public and file_size_limit = 16777216
                            and allowed_mime_types @> array['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/webm']
                            and cardinality(allowed_mime_types) = 5) then 'ok' else 'bad' end,
         coalesce(max(case when public then '공개(위험)' else '비공개' end || ' · ' || coalesce((file_size_limit / 1048576)::text || 'MB', '한도 없음')
                      || ' · 소리 형식 ' || coalesce(cardinality(allowed_mime_types)::text || '개', '제한 없음')), '없음'),
         'SQL 5개를 다시 실행하면 비공개 · 16MB · 5개로 맞춰져요'
  from storage.buckets where id = 'recordings'
  union all
  select 23, '프로필 사진 보관함(avatars)',
         case when bool_and(not public and file_size_limit = 204800 and allowed_mime_types = array['image/jpeg']) then 'ok' else 'bad' end,
         coalesce(max(case when public then '공개(위험)' else '비공개' end || ' · ' || coalesce((file_size_limit / 1024)::text || 'KB', '한도 없음')
                      || ' · ' || coalesce(array_to_string(allowed_mime_types, ', '), '형식 제한 없음')), '없음'),
         'SQL 5개를 다시 실행하면 비공개 · 200KB · image/jpeg 로 맞춰져요'
  from storage.buckets where id = 'avatars'
  union all
  select 21, '보관함 규칙 6개 (녹음 3 + 사진 3)',
         case when count(*) filter (where policyname in ('recordings_insert', 'recordings_select', 'recordings_delete',
                                                         'avatars_insert', 'avatars_select', 'avatars_delete')) = 6
                   and count(*) = 6 then 'ok' else 'bad' end,
         count(*) || '개: ' || coalesce(string_agg(policyname, ', ' order by policyname), '없음'),
         '6개보다 적으면 SQL 5개를 다시 실행. 다른 규칙이 섞여 있으면 화면을 보여 주기'
  from pg_policies where schemaname = 'storage' and tablename = 'objects'
  union all
  select 22, '올린 녹음의 크기·형식 기록', case when objects in ('0', '-') then 'info' when objects = meta then 'ok' else 'bad' end,
         case when objects in ('0', '-') then '아직 올린 녹음 없음' else objects || '개 중 ' || meta || '개 정상' end,
         case when objects in ('0', '-') then '공유를 한 번 시험한 뒤 다시 점검' else '화면을 보여 주기' end
  from c
  union all
  select 30, '자동으로 도는 장치 ' || w.name, case when count(t.oid) = 1 then 'ok' else 'bad' end,
         case when count(t.oid) = 1 then '켜짐' else '없음' end, 'SQL 5개를 다시 실행'
  from (values ('탈퇴할 때 팀·신고 정리', 'on_auth_user_delete'), ('프로필 검사', 'profiles_guard'),
               ('좋아요·싫어요 규칙 검사', 'reactions_guard'), ('새 신고 알림', 'notify_new_report')) as w(name, trg)
  left join pg_trigger t on t.tgname = w.trg and not t.tgisinternal and t.tgenabled <> 'D'
  group by w.name
  union all
  select 31, '서버 함수 주인의 권한', case when bool_and(o.rolbypassrls or o.rolsuper) then 'ok' else 'bad' end,
         coalesce(string_agg(distinct o.rolname, ', '), '함수 없음'), '화면을 보여 주기 (SHARING.md §A.6 대비책을 넣어야 해요)'
  from fns join pg_roles o on o.oid = fns.proowner where s = 'public' and f in ('finish_post', 'my_orphan_files')
  union all
  select 32, '계정 줄 잠그기 권한', case when has_table_privilege('auth.users', 'UPDATE') then 'ok' else 'bad' end,
         case when has_table_privilege('auth.users', 'UPDATE') then '있음' else '없음' end, '화면을 보여 주기'
  union all
  -- 계정을 지울 때(앱·대시보드) 녹음 파일의 주인 표시가 막지 않는지: 연결(FK)이 없거나, 있어도 탈퇴 장치가 먼저 비울 수 있으면 됨
  select 33, '녹음이 남은 계정도 지울 수 있음',
         case when count(*) = 0 or has_table_privilege('storage.objects', 'UPDATE') then 'ok' else 'bad' end,
         case when count(*) = 0 then '막는 연결 없음' else '연결 ' || count(*) || '개, 탈퇴할 때 비움' end, '화면을 보여 주기'
  from pg_constraint k
  where k.contype = 'f' and k.conrelid = 'storage.objects'::regclass and k.confrelid = 'auth.users'::regclass
    and k.confdeltype not in ('c', 'n', 'd')
  union all
  select 40, '매일 자동 정리', case when cron_job like '켜짐%' then 'ok' else 'bad' end,
         case cron_job when '-' then '예약 기능(pg_cron) 꺼짐' when '없음' then '예약 안 됨' else cron_job end,
         'supabase/enable-cron.sql 을 붙여넣고 실행'
  from c
  union all
  select 41, '자동 정리 마지막 결과', case when cron_run like 'succeeded%' then 'ok' when cron_run in ('-', '없음') then 'info' else 'bad' end,
         case when cron_run in ('-', '없음') then '아직 안 돎' else cron_run end,
         case when cron_run in ('-', '없음') then '매일 새벽 3시 23분에 돌아요. 내일 다시 점검' else '화면을 보여 주기' end
  from c
  union all
  select 42, '신고 알림(Discord)',
         case when alert_net = '켜짐' and alert_url = '맞음' then 'ok' when alert_url in ('-', '없음') then 'info' else 'bad' end,
         case when alert_url in ('-', '없음') then '아직 안 켬' when alert_url <> '맞음' then '웹훅 주소가 이상함'
              when alert_net <> '켜짐' then '보내는 기능(pg_net) 꺼짐' else '켜짐' end,
         case when alert_url in ('-', '없음', '맞음') then '1.1을 열기 전에 켜기: ' else 'Vault 의 report_webhook_url 을 다시 넣고: ' end
           || 'supabase/enable-alerts.sql (CHECKLIST 8-2 의 4번)'
  from c
  union all
  select 43, '마지막 알림이 Discord 에 도착', case when alert_wait then 'bad' when alert_last like '2%' then 'ok' when alert_last in ('-', '없음') then 'info' else 'bad' end,
         case when alert_wait then '아직 서버 안에서 기다리는 중' when alert_last in ('-', '없음') then '최근 6시간 안에 보낸 것 없음' else alert_last end,
         case when alert_wait then '1분쯤 뒤에도 그대로면 enable-alerts.sql 을 한 번 더 실행 (밀린 알림도 같이 나가요)'
              when alert_last in ('-', '없음') then '결과는 6시간만 남아요. 시험하려면 enable-alerts.sql 을 다시 실행'
              when alert_last like '429%' then '알림이 한꺼번에 많이 나가서 Discord 가 잠깐 막았어요. 주소는 그대로 두고, select * from private.mod_open_reports; 로 놓친 신고가 없는지 보기'
              when alert_last ~ '^40[14]' then '웹훅이 지워졌거나 주소가 틀렸어요 → Vault 의 값을 바꾸고 enable-alerts.sql 을 다시 실행'
              when alert_last like '400%' then '웹훅을 포럼 채널에 만들었으면 보통 글자 채널에 새로 만들어 Vault 의 값을 바꾸기'
              when alert_last like '4%' then '주소는 그대로 두고, 이 화면을 캡처해서 물어보기'
              else '잠깐 끊긴 것일 수 있어요 → enable-alerts.sql 을 다시 실행' end
  from c
  union all
  select 44, '확인 안 한 신고 다시 알림', case when remind_job like '켜짐%' then 'ok' else 'bad' end,
         case remind_job when '-' then '예약 기능(pg_cron) 꺼짐' when '없음' then '예약 안 됨' else remind_job end,
         'supabase/enable-cron.sql 을 붙여넣고 실행'
  from c
  union all
  select 50, '로그인 기록(이메일이 들어 있음)', case when audit in ('0', '-') then 'ok' else 'info' end,
         case when audit = '-' then '표 없음' else audit || '줄' end,
         '1.1을 열기 전에: Authentication → Audit Logs 에서 데이터베이스에 쓰기를 끄고, 쌓인 것을 지우기 (CHECKLIST 8-2)'
  from c
  union all
  select 51, '로그인 기록 지우기 권한',
         case when to_regclass('auth.audit_log_entries') is null then 'ok'
              when has_table_privilege(to_regclass('auth.audit_log_entries')::oid, 'DELETE') then 'ok' else 'bad' end,
         case when to_regclass('auth.audit_log_entries') is null then '표 없음'
              when has_table_privilege(to_regclass('auth.audit_log_entries')::oid, 'DELETE') then '있음' else '없음' end,
         '매일 정리가 이 기록을 못 지워요 → 데이터베이스에 쓰기를 꼭 끄기'
  union all
  select 52, '이메일 확인을 하루 넘게 안 한 계정', case when unconfirmed in ('0', '-') then 'ok' else 'info' end, unconfirmed || '개',
         '많으면 Confirm email 이 켜져 있는지 확인'
  from c
  union all
  select 53, '익명 계정', case when anonymous in ('0', '-') then 'ok' else 'bad' end, anonymous || '개',
         'Authentication → Sign In / Providers 에서 익명 로그인 끄기'
  from c
  union all
  select 60, '글자 설정(여러 나라 글자)',
         case when pg_encoding_to_char(encoding) = 'UTF8' and datctype ~* 'utf-?8' then 'ok' else 'bad' end,
         pg_encoding_to_char(encoding) || ' · ' || datctype, '화면을 보여 주기 (다른 나라 금칙어 비교가 틀릴 수 있어요)'
  from pg_database where datname = current_database()
  union all
  select 61, '금칙어', case when banned ~ '^[0-9]+$' and banned::int > 100 then 'ok' else 'info' end, banned || '개',
         '나라별 목록이 아직 없어요 → SQL 5개를 다시 실행 (CHECKLIST 8-2)'
  from c
  union all
  select 62, '서버 설정값', case when terms in ('-', '없음') then 'bad' else 'info' end, terms, '약관·동의서 버전, 신고 몇 번에 숨기는지, 14세 미만 가입(on/off)'
  from c
  union all
  select 63, '앱 요청 시간 제한', 'info', coalesce(string_agg(rolname || ' ' || substring(cfg from '=(.*)$'), ' · ' order by rolname), '기본값'),
         '이보다 오래 걸리는 요청은 끊겨요 (보통 anon 3초, authenticated 8초)'
  from pg_roles, unnest(rolconfig) as cfg where rolname in ('anon', 'authenticated') and cfg like 'statement_timeout=%'
)
select case state when 'ok' then '✅' when 'bad' then '❌' else 'ℹ️' end as "결과",
       item as "항목", now_value as "지금 값", case when state = 'ok' then '' else todo end as "할 일"
from checks
order by no, item;
