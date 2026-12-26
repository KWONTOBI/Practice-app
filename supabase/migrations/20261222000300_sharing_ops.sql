-- 1.1 나눔 ③ 운영: 계정 삭제 트리거(팀 넘기기), 자동 정리, 운영자 함수·뷰, 신고 알림, 매일 정리 예약(cron),
--               그리고 맨 끝의 "마지막 권한 정리"
-- 실행 순서: 000 → 100 → 200 → 이 파일(300). 여러 번 실행해도 안전해요.
-- pg_cron 을 나중에 켰다면 이 파일을 한 번 더 실행하세요 (매일 정리 예약이 그때 생겨요).
-- 설계 문서: supabase/SHARING.md (§A.5, §A.9)

-- ① 계정 삭제 트리거: 앱 탈퇴, 대시보드에서 삭제, 동의 철회 후 운영자 삭제, 보호자 임시 계정 삭제 모두 이 길을 지남
create or replace function private.on_auth_user_delete()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  no_name boolean;
begin
  -- 팀장인 팀은 가장 오래된 팀원에게 넘김 (혼자면 팀 삭제)
  perform private.hand_over_teams(old.id);
  -- 이 사람을 향한 신고는 남김: 탈퇴 시각과 닉네임을 적어 둠 (target_user_id 는 FK 가 null 로 바꿈). 1년 뒤 purge_all 이 지움
  --   만 14세 미만이거나 보호자 동의가 철회된 사람이면 닉네임도 남기지 않음 (null). 이 줄들은 아직 지워지기 전이라 확인할 수 있음
  no_name := private.is_minor(old.id)
             or exists (select 1 from private.guardian_consents g
                        where g.child_id = old.id and g.withdrawn_at is not null);
  update public.reports r
  set target_deleted_at = now(),
      target_nickname = case when no_name then null
                             else coalesce(r.target_nickname,
                                           (select pr.nickname from public.profiles pr where pr.id = old.id)) end
  where r.target_user_id = old.id and r.target_deleted_at is null;
  -- 남은 녹음·프로필 사진 파일 줄의 주인 표시를 비움 (예전 프로젝트의 owner FK 때문에 삭제가 실패하지 않게. UPDATE 라서 삭제 금지 장치에 안 걸림)
  update storage.objects o set owner = null, owner_id = null
  where o.bucket_id in ('recordings', 'avatars') and (o.owner = old.id or o.owner_id = old.id::text);
  return old;
end;
$$;
revoke all on function private.on_auth_user_delete() from public, anon, authenticated;

-- create or replace trigger: auth.users 주인이 아니어도 TRIGGER 권한만으로 됨 (호스팅 Supabase 에서 drop trigger 가 막힐 때 대비)
create or replace trigger on_auth_user_delete before delete on auth.users
  for each row execute function private.on_auth_user_delete();

-- ② 자동 정리 (매일): 지운 개수를 돌려줌
create or replace function private.purge_all()
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  n_drafts int;
  n_tokens int;
  n_rates int;
  n_users int;
  n_reports int;
  n_logs int;
  ids uuid[];
begin
  -- 회원 탈퇴와 겹치지 않게 (같은 줄을 서로 거꾸로 잠그는 교착 방지. 정리가 끝날 때까지 탈퇴가 잠깐 기다림)
  perform pg_advisory_xact_lock(hashtextextended('delete_my_account', 0));
  -- 24시간 지난 '업로드 중' 초안 (올라간 파일은 운영 뷰 mod_orphan_files 에 나타남)
  delete from public.posts x where x.status = 'uploading' and x.created_at <= now() - interval '24 hours';
  get diagnostics n_drafts = row_count;
  -- 만료된 보호자 토큰
  delete from private.guardian_tokens t where t.token_hash in (
    select x.token_hash from private.guardian_tokens x where x.expires_at <= now() for update skip locked);
  get diagnostics n_tokens = row_count;
  -- 2일 지난 횟수 기록
  delete from private.rate_events r where r.at <= now() - interval '2 days';
  get diagnostics n_rates = row_count;
  -- 나눔 가입도 프로필도 없는 계정: 보호자 임시 계정은 1일, 그 밖은 7일 지나면 삭제
  --   지금 다른 곳에서 잡고 있는 계정(예: 바로 이 순간 가입 중)은 건너뜀 → 다음 날 다시 봄
  --   두 번에 나눔: 먼저 계정 줄을 잠그고, 그다음 문장(새로 본 자료)에서 아직도 가입·프로필이 없는지 다시 확인
  --   → 정리가 도는 사이에 막 가입을 마친 계정이 지워지지 않음
  select array_agg(z.id) into ids from (
    select u.id from auth.users u
    where not exists (select 1 from private.member_status m where m.user_id = u.id)
      and not exists (select 1 from public.profiles p where p.id = u.id)
      and u.created_at <= now() - case when u.raw_user_meta_data ->> 'guardian_only' = 'true'
                                       then interval '1 day' else interval '7 days' end
    for update of u skip locked) z;
  delete from auth.users u
  where u.id = any (ids)
    and not exists (select 1 from private.member_status m where m.user_id = u.id)
    and not exists (select 1 from public.profiles p where p.id = u.id);
  get diagnostics n_users = row_count;
  -- 신고 기록: 신고당한 사람이 탈퇴한 지 1년, 처리(actioned·dismissed)한 지 1년 지난 것
  delete from public.reports r
  where (r.target_user_id is null and coalesce(r.target_deleted_at, r.created_at) <= now() - interval '1 year')
     or (r.status <> 'open' and coalesce(r.resolved_at, r.created_at) <= now() - interval '1 year');
  get diagnostics n_reports = row_count;
  -- 로그인 기록(auth.audit_log_entries, 이메일이 들어 있음): 90일 지난 것 + 지운 계정의 것
  --   표가 없거나 지울 권한이 없으면(호스팅 Supabase 제한 등) 건너뛰고 null (나머지 정리는 그대로)
  begin
    if pg_catalog.to_regclass('auth.audit_log_entries') is not null then
      execute $q$
        delete from auth.audit_log_entries a
        where a.created_at <= now() - interval '90 days'
           or (a.payload ->> 'actor_id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
               and not exists (select 1 from auth.users u
                               where u.id = case when a.payload ->> 'actor_id'
                                                      ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                                 then (a.payload ->> 'actor_id')::uuid end))
      $q$;
      get diagnostics n_logs = row_count;
    end if;
  exception when others then
    n_logs := null;
  end;
  return jsonb_build_object('drafts', n_drafts, 'guardian_tokens', n_tokens,
                            'rate_events', n_rates, 'users', n_users,
                            'reports', n_reports, 'audit_logs', n_logs);
end;
$$;
revoke all on function private.purge_all() from public, anon, authenticated;

-- ③ 운영자용 (SQL Editor 에서 postgres 로 실행. 앱은 못 부름)

-- 열린 신고 목록 (오래된 순): select * from private.mod_open_reports;
--   신고당한 사람이 탈퇴했으면 target_user_id 는 null, 닉네임은 신고 당시 것, target_deleted_at 에 탈퇴 시각 (한 건씩 따로 보임)
--   (만 14세 미만이었거나 보호자 동의가 철회된 사람은 author_nickname 이 null)
--   kind = 'avatar' 는 프로필 이모지·사진 신고: title 에 신고 당시 이모지(또는 '사진 파일이름'), avatar_now 에 지금 것
--   report_id = 그 줄에서 가장 최근 신고 번호: 숨기거나 지울 것이 없는 줄(사람 신고, 이미 지운 글·사진)을 mod_close_report 로 닫을 때 씀
create or replace view private.mod_open_reports with (security_invoker = true) as
select r.post_id,
       r.kind,
       r.target_user_id,
       coalesce(pr.nickname, max(r.target_nickname)) as author_nickname,
       max(r.post_title) as title,
       p.audio_path,
       count(distinct r.reporter_id) as reporters,
       array_agg(distinct r.reason order by r.reason) as reasons,
       min(r.created_at) as oldest_report_at,
       private.is_minor(r.target_user_id) as author_is_minor,
       max(r.target_deleted_at) as target_deleted_at,
       case when r.kind = 'avatar' then coalesce(av.emoji, av.photo_path) end as avatar_now,
       max(r.id) as report_id
from public.reports r
left join public.posts p on p.id = r.post_id
left join public.profiles pr on pr.id = r.target_user_id
left join public.avatars av on av.user_id = r.target_user_id
where r.status = 'open'
group by r.post_id, r.kind, r.target_user_id, pr.nickname, p.audio_path, av.emoji, av.photo_path,
         case when r.post_id is null then r.post_title end,
         case when r.target_user_id is null then r.id end
order by min(r.created_at);

-- 숨기기(true) / 숨김 풀기(false, 다시 자동 숨김 안 되게 review_locked)
create or replace function private.mod_hide_post(p_post uuid, p_hide boolean)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  perform 1 from public.posts x where x.id = p_post for update;
  if not found then
    raise exception 'not_found';
  end if;
  if p_hide then
    update public.posts x set hidden_at = coalesce(x.hidden_at, now()), hidden_reason = 'moderator'
    where x.id = p_post;
    update public.reports r set status = 'actioned', resolved_at = now()
    where r.post_id = p_post and r.status = 'open';
  else
    update public.posts x set review_locked = true, hidden_at = null, hidden_reason = null
    where x.id = p_post;
    update public.reports r set status = 'dismissed', resolved_at = now()
    where r.post_id = p_post and r.status = 'open';
  end if;
end;
$$;
revoke all on function private.mod_hide_post(uuid, boolean) from public, anon, authenticated;

-- 글 삭제 → 파일 경로를 돌려줌 (운영자가 Storage 화면에서 그 파일을 지움). 신고 기록은 남음
create or replace function private.mod_delete_post(p_post uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  update public.reports r set status = 'actioned', resolved_at = now()
  where r.post_id = p_post and r.status = 'open';
  delete from public.posts x where x.id = p_post returning x.audio_path into v_path;
  if v_path is null then
    raise exception 'not_found';
  end if;
  return v_path;
end;
$$;
revoke all on function private.mod_delete_post(uuid) from public, anon, authenticated;

-- 프로필 이모지·사진: 숨기기(true, 새로 골라도 계속 숨김) / 괜찮음(false, 지금 것은 신고로 다시 숨지 않음)
create or replace function private.mod_hide_avatar(p_user uuid, p_hide boolean)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if p_hide then
    update public.avatars x set hidden_at = coalesce(x.hidden_at, now()), hidden_reason = 'moderator'
    where x.user_id = p_user;
  else
    update public.avatars x set review_locked = true, hidden_at = null, hidden_reason = null
    where x.user_id = p_user;
  end if;
  if not found then
    raise exception 'not_found';
  end if;
  update public.reports r set status = case when p_hide then 'actioned' else 'dismissed' end, resolved_at = now()
  where r.kind = 'avatar' and r.target_user_id = p_user and r.status = 'open';
end;
$$;
revoke all on function private.mod_hide_avatar(uuid, boolean) from public, anon, authenticated;

-- 프로필 이모지·사진 없애기 (숨김도 풀려서 새로 고를 수 있음) → 사진이면 파일 경로를 돌려줌 (운영자가 Storage 의 avatars 에서 지움)
create or replace function private.mod_delete_avatar(p_user uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_path text;
begin
  delete from public.avatars x where x.user_id = p_user returning x.photo_path into v_path;
  if not found then
    raise exception 'not_found';
  end if;
  update public.reports r set status = 'actioned', resolved_at = now()
  where r.kind = 'avatar' and r.target_user_id = p_user and r.status = 'open';
  return v_path;
end;
$$;
revoke all on function private.mod_delete_avatar(uuid) from public, anon, authenticated;

-- 신고 닫기: 숨기거나 지울 것이 없는 줄만 (사람 신고, 글쓴이가 이미 지운 글, 이미 바뀐 이모지·사진). 닫은 개수를 돌려줌
--   p_report = mod_open_reports 의 report_id, p_actioned = 조치했으면(정지 등) true, 문제없으면 false
--   뷰의 한 줄에 묶인 신고가 같이 닫힘. 목록을 본 뒤에 새로 들어온 신고(더 큰 번호)는 안 닫고 남김
--   글·사진이 아직 있거나 이모지·사진이 숨겨진 상태면 거절 → mod_hide_post·mod_hide_avatar 로 (숨김 상태까지 같이 정리되게)
create or replace function private.mod_close_report(p_report bigint, p_actioned boolean)
returns int
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  t public.reports%rowtype;
  n int;
begin
  if p_actioned is null then
    raise exception 'invalid_input';
  end if;
  select * into t from public.reports r where r.id = p_report and r.status = 'open';
  if not found then
    raise exception 'not_found';
  end if;
  if t.post_id is not null then
    raise exception '글이 아직 있어요 → private.mod_hide_post(글 번호, true 숨기기 / false 문제없음) 를 쓰세요';
  end if;
  -- 신고당한 바로 그 그림이 아직 있거나, 바꿨어도 자동 숨김이 남아 있음 (닫기만 하면 새 그림이 계속 안 보임)
  if t.kind = 'avatar' and exists (select 1 from public.avatars a
                                   where a.user_id = t.target_user_id
                                     and (a.hidden_at is not null
                                          or a.set_at <= (select max(r.created_at) from public.reports r
                                                          where r.kind = 'avatar' and r.status = 'open' and r.id <= t.id
                                                            and r.target_user_id = t.target_user_id
                                                            and r.post_title is not distinct from t.post_title))) then
    raise exception '이모지·사진이 아직 있거나 숨겨진 상태예요 → private.mod_hide_avatar(사람 번호, true 숨기기 / false 문제없음·다시 보이기) 를 쓰세요';
  end if;
  update public.reports r set status = case when p_actioned then 'actioned' else 'dismissed' end, resolved_at = now()
  where r.status = 'open' and r.kind = t.kind and r.post_id is null and r.id <= t.id
    and r.target_user_id is not distinct from t.target_user_id
    and r.post_title is not distinct from t.post_title
    and (t.target_user_id is not null or r.id = t.id);
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function private.mod_close_report(bigint, boolean) from public, anon, authenticated;

-- 정지 (p_until = 'infinity' 면 영구, null 이면 풀기)
create or replace function private.mod_suspend(p_user uuid, p_until timestamptz, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  update private.member_status m set suspended_until = p_until, suspend_reason = left(p_reason, 200)
  where m.user_id = p_user;
  if not found then
    raise exception 'not_found';
  end if;
end;
$$;
revoke all on function private.mod_suspend(uuid, timestamptz, text) from public, anon, authenticated;

-- 보호자 동의 철회: 그 보호자 이메일로 동의한 자녀 모두 철회 + 자녀별 파일 이름
--   (녹음은 recordings 버킷 안의 이름 그대로, 프로필 사진은 앞에 'avatars/' 가 붙음)
-- 절차(store/CHECKLIST.md): 파일 삭제 → delete from auth.users where id = '<child_id>'; (7일 안)
create or replace function private.mod_withdraw_consent(p_guardian_email text)
returns table (child_id uuid, files text[])
language plpgsql volatile security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  return query
  with w as (
    update private.guardian_consents g set withdrawn_at = coalesce(g.withdrawn_at, now())
    where g.guardian_email_hash = private.email_hash(p_guardian_email)
    returning g.child_id as cid
  )
  select w.cid,
         coalesce((select array_agg(case o.bucket_id when 'avatars' then 'avatars/' else '' end || o.name
                                    order by o.bucket_id desc, o.name)
                   from storage.objects o
                   where o.bucket_id in ('recordings', 'avatars') and (storage.foldername(o.name))[1] = w.cid::text),
                  '{}'::text[])
  from w;
end;
$$;
revoke all on function private.mod_withdraw_consent(text) from public, anon, authenticated;

-- 금칙어 추가·바꾸기 (검사와 같은 모양으로 다듬어 저장. 모든 나라 글자 가능). 방법 5가지는 100 의 banned_terms 설명
--   select private.mod_add_banned_term('낱말', 'part');    한 낱말 안 어디든 막기 (보통 이것)
--   select private.mod_add_banned_term('낱말', 'word');    그 낱말만 따로 썼을 때만 막기 (짧은 말)
--   select private.mod_add_banned_term('멀쩡한 말', 'allow');  이 말은 막지 않기
--   select private.mod_add_banned_term('낱말', 'off');     금칙어에서 빼기
drop function if exists private.mod_add_banned_term(text);   -- 방법(p_how)이 없던 옛 모양
create or replace function private.mod_add_banned_term(p_term text, p_how text default 'loose')
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v text := case when p_how = 'loose' then private.norm_text(p_term) else private.norm_words(p_term) end;
begin
  -- 한 글자는 영어가 아니고 loose 도 아닐 때만 ('ㅄ' 같은 말. 'x' 한 글자를 넣으면 거의 모든 문장이 막힘)
  if p_how is null or p_how not in ('loose', 'part', 'word', 'allow', 'off')
     or char_length(v) not between (case when p_how = 'loose' then 2 else 1 end) and 30 or v ~ '^[a-z]$' then
    raise exception 'invalid_input';
  end if;
  insert into private.banned_terms (term, how) values (v, p_how)
  on conflict (term) do update set how = excluded.how;
end;
$$;
revoke all on function private.mod_add_banned_term(text, text) from public, anon, authenticated;

-- 1일 지난, 주인 글이 없는 녹음과 안 쓰는 프로필 사진 (매주 확인해서 Storage 화면의 그 버킷에서 지움)
create or replace view private.mod_orphan_files with (security_invoker = true) as
select o.name, o.created_at, (o.metadata ->> 'size')::bigint as size_bytes, o.bucket_id
from storage.objects o
where o.created_at <= now() - interval '1 day'
  and ((o.bucket_id = 'recordings' and not exists (select 1 from public.posts p where p.audio_path = o.name))
       or (o.bucket_id = 'avatars' and not exists (select 1 from public.avatars a where a.photo_path = o.name)))
order by o.created_at;

-- ④ 신고 알림 (선택): pg_net 이 켜져 있고 Vault 에 report_webhook_url(Discord 웹훅 주소)이 있을 때만. 켜는 법 = supabase/enable-alerts.sql
--    없거나 실패해도 오류를 내지 않음 → 신고는 그대로 저장. 본문에는 제목·닉네임·이메일 같은 개인정보를 넣지 않음

-- 운영자(Discord)에게 한 줄 보내기 → 보낸 번호 (못 보내면 null). 진짜로 나가는 것은 저장이 끝난 뒤 pg_net 이 함
create or replace function private.send_operator_alert(p_text text)
returns bigint
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  v_url text;
  v_id bigint;
begin
  if p_text is null or pg_catalog.to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'net' and p.proname = 'http_post') then
    return null;
  end if;
  execute 'select decrypted_secret from vault.decrypted_secrets where name = ''report_webhook_url'' limit 1' into v_url;
  v_url := btrim(v_url, E' \t\r\n');      -- 복사할 때 딸려 온 빈칸·줄바꿈
  if v_url is null or v_url !~ '^https://' then
    return null;
  end if;
  -- User-Agent 모양은 Discord 가 정한 것 (없거나 다르면 막힐 수 있다고 함): https://docs.discord.com/developers/reference#user-agent
  execute 'select net.http_post(url := $1, body := $2, headers := $3, timeout_milliseconds := 5000)'
    using v_url, jsonb_build_object('content', p_text),
          '{"Content-Type": "application/json", "User-Agent": "DiscordBot (https://github.com/supabase/pg_net, 1.0)"}'::jsonb into v_id;
  return v_id;
exception when others then
  return null;
end;
$$;
revoke all on function private.send_operator_alert(text) from public, anon, authenticated;

-- 새 신고가 들어온 순간 알림 (사유 이름은 앱의 REPORT_REASONS 와 같게: src/sharing.test.ts 가 비교)
--   한꺼번에 몰리면 10분에 5번까지만 하나씩 알리고, 6번째는 "많이 들어와요" 한 줄, 그 뒤로는 조용히 (Discord 가 막으면 진짜 급한 알림까지 사라짐)
--   어린이 안전 신고는 따로 세서 다른 신고에 묻히지 않음. 못 알린 신고도 저장되고 다시 알림이 챙김. 신고를 기다리게 하지 않으려고 잠그지 않음
create or replace function private.notify_new_report()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_what text := case new.kind when 'post' then '글' when 'user' then '사람' else '프로필 이모지·사진' end;
  v_why text := case new.reason
    when 'spam' then '스팸·광고'
    when 'abuse' then '욕설·괴롭힘'
    when 'hate' then '혐오·차별'
    when 'sexual' then '성적인 내용'
    when 'violence' then '폭력·위협'
    when 'privacy' then '개인정보 노출'
    when 'copyright' then '저작권 침해(남의 녹음·음원)'
    when 'child_safety' then '어린이 안전 위협'
    else '기타' end;
  urgent boolean := new.reason = 'child_safety';
  n int;
begin
  select count(*) into n from public.reports r      -- 방금 들어온 것까지
  where r.created_at > now() - interval '10 minutes' and (r.reason = 'child_safety') = urgent;
  if n > 6 then
    return null;
  end if;
  if n = 6 then
    perform private.send_operator_alert(
      case when urgent then '🚨 **급한 신고(어린이 안전)가' else '📮 **신고가' end || ' 한꺼번에 많이 들어오고 있어요** · 잠시 하나씩은 안 알려요'
      || E'\n목록을 봐 주세요 → SQL Editor: `select * from private.mod_open_reports;`');
    return null;
  end if;
  perform private.send_operator_alert(
    case when urgent then '🚨 **급한 신고** · ' else '📮 **새 신고** · ' end || v_what || ' · ' || v_why
    || case when urgent then E'\n지금 바로 확인해 주세요' else E'\n24시간 안에 확인해 주세요' end
    || ' → SQL Editor: `select * from private.mod_open_reports;`');
  return null;
end;
$$;
revoke all on function private.notify_new_report() from public, anon, authenticated;

-- 아직 확인 안 한 신고를 다시 알림 (하루 두 번. 처음 알림이 사라졌거나 잊었을 때). 없으면 아무것도 안 보냄
--   어린이 안전 신고가 섞여 있으면 맨 앞에 급하다고 알림
create or replace function private.remind_open_reports()
returns bigint
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  n int;
  h int;
  k int;
begin
  select count(*), floor(extract(epoch from now() - min(v.oldest_report_at)) / 3600),
         count(*) filter (where 'child_safety' = any (v.reasons))
  into n, h, k
  from private.mod_open_reports v;
  if n = 0 then
    return null;
  end if;
  return private.send_operator_alert(
    case when k > 0 then '🚨 **어린이 안전 신고 ' || k || E'건 포함** · 지금 바로 확인해 주세요\n' else '' end
    || '⏰ **아직 확인 안 한 신고 ' || n || '건** · 가장 오래된 것은 '
    || case when h < 1 then '방금' else h || '시간 전' end
    || case when h >= 24 then E'\n⚠️ 약속한 24시간이 지났어요' when k > 0 then '' else E'\n24시간 안에 확인해 주세요' end
    || ' → SQL Editor: `select * from private.mod_open_reports;`');
end;
$$;
revoke all on function private.remind_open_reports() from public, anon, authenticated;

drop trigger if exists notify_new_report on public.reports;
create trigger notify_new_report after insert on public.reports
  for each row execute function private.notify_new_report();

-- ⑤ 매일 정리와 신고 다시 알림 예약 (pg_cron 이 켜져 있을 때만. 같은 이름이면 덮어씀)
--    다시 알림: 한국 시간 아침 9시와 밤 9시 (알림을 안 켰으면 아무 일도 안 함)
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('pp-purge-daily', '23 18 * * *', 'select private.purge_all()');
    perform cron.schedule('pp-remind-reports', '0 0,12 * * *', 'select private.remind_open_reports()');
  end if;
end $$;

-- ⑥ 마지막 권한 정리 (이 파일 맨 끝에 있어야 함)
revoke create on schema public from public, anon, authenticated;
revoke all on all tables in schema public from anon;
-- 1.1 새 public 표는 앱이 직접 못 읽고 못 씀 (서버 함수로만)
revoke all on table public.friend_requests, public.friendships, public.blocks, public.teams,
  public.team_members, public.posts, public.reactions, public.reports, public.avatars from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
-- profiles 는 authenticated 에 select·insert·update 유지 (000 파일)
revoke all on all tables in schema private from public, anon, authenticated;
revoke all on all sequences in schema private from public, anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;
revoke all on all functions in schema private from public, anon, authenticated;

-- 앱(로그인한 사람)이 부를 수 있는 서버 함수: 딱 이 39개
grant execute on function
  public.register_member(text, text),
  public.accept_terms(text),
  public.create_guardian_consent(text, text),
  public.my_sharing_status(),
  public.create_post(text, text, text, jsonb, text, date, text, uuid, text, int, boolean),
  public.finish_post(uuid),
  public.my_post_for_goal(text),
  public.update_post_audience(uuid, text, uuid),
  public.delete_post(uuid),
  public.my_orphan_files(),
  public.get_feed(text, uuid, text, uuid, int),
  public.my_post_stats(uuid[]),
  public.set_reaction(uuid, text),
  public.my_reaction_stats(),
  public.send_friend_request(text),
  public.respond_friend_request(uuid, boolean),
  public.cancel_friend_request(uuid),
  public.remove_friend(uuid),
  public.list_friends(),
  public.create_team(text),
  public.join_team(text),
  public.leave_team(uuid),
  public.remove_team_member(uuid, uuid),
  public.rotate_team_code(uuid),
  public.delete_team(uuid),
  public.list_my_teams(),
  public.list_team_members(uuid),
  public.block_user(uuid),
  public.unblock_user(uuid),
  public.list_blocked(),
  public.report_post(uuid, text),
  public.report_user(uuid, text),
  public.start_avatar_photo(),
  public.set_avatar(text, text, text),
  public.clear_avatar(),
  public.my_avatar(),
  public.get_avatars(uuid[]),
  public.report_avatar(uuid, text),
  public.delete_my_account()
to authenticated;

-- 저장소 정책이 부르는 private 함수 4개 (정책은 부르는 사람 권한으로 실행돼서 필요)
grant execute on function private.can_view_audio(text), private.can_attach_audio(text),
  private.can_view_avatar_file(text), private.can_attach_avatar(text) to authenticated;
-- supabase_realtime 발행에는 아무 표도 넣지 않음
