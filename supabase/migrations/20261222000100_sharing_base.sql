-- 1.1 나눔 ① 바탕: 스키마, 설정, 회원 상태(member_status), 보호자 동의, 횟수 제한, 금칙어, 도우미 함수,
--               가입 서버 함수(register_member 등), 프로필 가입 확인 트리거
-- 실행 순서: 20261220000000_profiles.sql → 이 파일(100) → 200 → 300
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run. 여러 번 실행해도 안전해요.
-- 설계 문서: supabase/SHARING.md (§A)
--
-- 공통 약속
-- - 모든 함수는 search_path 를 비워 두고(set search_path = ''), 이름을 스키마까지 다 적어요.
-- - 앱이 부르는 서버 함수(RPC)는 security definer. 실행 권한은 파일 300 끝에서 한꺼번에 줘요.
-- - 앱에 보이는 에러는 raise exception '<코드>' 한 가지 모양 (코드는 SHARING.md §A.8).
-- - 잠금 순서(교착 방지): ① 내 member_status 줄 → ② take_rate 권고 잠금 → ③ lock_pair 짝 잠금
--                        → ④ teams 줄 → ⑤ posts 줄 → ⑥ 그 밖의 줄

-- ① 스키마
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create schema if not exists private;              -- Data API 에 노출되지 않는 스키마
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;   -- 저장소 정책이 private 함수 2개를 불러서 필요

-- ② 서버 설정 (운영자가 SQL 로 바꿈. 예: 미성년 가입 멈추기 → minors_enabled = 'off')
create table if not exists private.settings (
  key text primary key,
  value text not null
);
alter table private.settings enable row level security;
insert into private.settings (key, value) values
  ('terms_version', '1.1'),
  ('consent_version', 'guardian-1'),
  ('report_hide_threshold', '3'),
  ('minors_enabled', 'on')
on conflict (key) do nothing;

-- ③ 표
-- 나눔 회원 상태: 가입(약관 동의)한 사람 한 줄. 나이·정지 정보
create table if not exists private.member_status (
  user_id uuid primary key references auth.users (id) on delete cascade,
  minor_until date,                                   -- 만 14세 미만만: 이 날부터 제한이 풀림 (태어난 달로 계산). 14세 이상은 null
  terms_version text not null,
  terms_accepted_at timestamptz not null default now(),
  suspended_until timestamptz,                        -- 'infinity' = 영구 정지
  suspend_reason text check (char_length(suspend_reason) <= 200),
  created_at timestamptz not null default now()
);
alter table private.member_status enable row level security;

-- 보호자 동의 토큰: 보호자가 인증하면 30분·1회용 토큰을 만들어 아이 가입 때 씀. 토큰 원문은 저장 안 함
create table if not exists private.guardian_tokens (
  token_hash bytea primary key,                       -- sha256(토큰)
  guardian_id uuid not null,                          -- FK 없음 (보호자 임시 계정이 먼저 지워질 수 있음)
  guardian_email_hash text not null,
  guardian_email_masked text not null,
  minor_until date not null,
  consent_version text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null                     -- now() + 30분
);
alter table private.guardian_tokens enable row level security;

-- 보호자 동의 기록 (아이 한 명당 한 줄). 보호자 이메일은 해시값과 가린 형태만
create table if not exists private.guardian_consents (
  child_id uuid primary key references auth.users (id) on delete cascade,
  guardian_email_hash text not null,
  guardian_email_masked text not null,
  consent_version text not null,
  method text not null default 'email_otp_in_app',
  consented_at timestamptz not null default now(),
  withdrawn_at timestamptz
);
alter table private.guardian_consents enable row level security;
create index if not exists guardian_consents_email_hash on private.guardian_consents (guardian_email_hash);

-- 횟수 제한 기록 (2일 지나면 정리)
create table if not exists private.rate_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  at timestamptz not null default now()
);
alter table private.rate_events enable row level security;
create index if not exists rate_events_user_action_at on private.rate_events (user_id, action, at);

-- 금칙어 (소문자, 2~30자. 글자·숫자만 남긴 문장 안에 들어 있으면 막음)
create table if not exists private.banned_terms (
  term text primary key check (term = lower(term) and char_length(term) between 2 and 30)
);
alter table private.banned_terms enable row level security;
insert into private.banned_terms (term) values ('운영자'), ('관리자') on conflict do nothing;

-- ④ 도우미 함수 (private, 앱이 직접 부르지 못함)

-- 설정 값 읽기
create or replace function private.setting(p_key text)
returns text
language sql stable security definer
set search_path = ''
as $$
  select s.value from private.settings s where s.key = p_key
$$;
revoke all on function private.setting(text) from public, anon, authenticated;

-- 태어난 해·달('YYYY-MM') → 제한이 풀리는 날. 생일 달 내내 13세로 보는 보수적 계산
-- 예: '2012-12' → 2027-01-01
create or replace function private.minor_until_from(p_birth_ym text)
returns date
language sql immutable security definer
set search_path = ''
as $$
  select case
    when p_birth_ym ~ '^\d{4}-(0[1-9]|1[0-2])$'
      then (to_date(p_birth_ym || '-01', 'YYYY-MM-DD') + interval '14 years 1 month')::date
  end
$$;
revoke all on function private.minor_until_from(text) from public, anon, authenticated;

-- 이메일 해시 (소문자·앞뒤 공백 정리 후 sha256)
create or replace function private.email_hash(p text)
returns text
language sql immutable security definer
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(lower(btrim(p)), 'UTF8'), 'sha256'), 'hex')
$$;
revoke all on function private.email_hash(text) from public, anon, authenticated;

-- 이메일 가리기: 'kim@gmail.com' → 'k***@g***.com'
create or replace function private.mask_email(p text)
returns text
language plpgsql immutable security definer
set search_path = ''
as $$
declare
  e text := lower(btrim(coalesce(p, '')));
  local_part text := split_part(e, '@', 1);
  domain_part text := split_part(e, '@', 2);
  tld text;
begin
  if local_part = '' or domain_part = '' then
    return '***';
  end if;
  if position('.' in domain_part) > 0 then
    tld := reverse(split_part(reverse(domain_part), '.', 1));
    return left(local_part, 1) || '***@' || left(domain_part, 1) || '***.' || tld;
  end if;
  return left(local_part, 1) || '***@' || left(domain_part, 1) || '***';
end;
$$;
revoke all on function private.mask_email(text) from public, anon, authenticated;

-- 로그인한 사람인지 (익명 로그인은 안 됨) → 내 id
create or replace function private.require_user()
returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'not_signed_in';
  end if;
  return me;
end;
$$;
revoke all on function private.require_user() from public, anon, authenticated;

-- 지금 만 14세 미만인지
create or replace function private.is_minor(u uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.member_status m
    where m.user_id = u and m.minor_until > current_date)
$$;
revoke all on function private.is_minor(uuid) from public, anon, authenticated;

-- 나눔을 쓸 수 있는 상태인지: 가입함 + 정지 아님 + (미성년이면 보호자 동의가 살아 있음)
create or replace function private.is_active(u uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from private.member_status m
    where m.user_id = u
      and (m.suspended_until is null or m.suspended_until <= now())
      and (m.minor_until is null or m.minor_until <= current_date
           or exists (select 1 from private.guardian_consents g
                      where g.child_id = u and g.withdrawn_at is null)))
$$;
revoke all on function private.is_active(uuid) from public, anon, authenticated;

-- 남의 글을 볼 수 있는 상태인지: is_active + 지금 약관에 동의 + 프로필 있음
create or replace function private.can_read(u uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_active(u)
     and exists (select 1 from private.member_status m
                 where m.user_id = u and m.terms_version = private.setting('terms_version'))
     and exists (select 1 from public.profiles p where p.id = u)
$$;
revoke all on function private.can_read(uuid) from public, anon, authenticated;

-- 읽기 게이트(R): 처음 걸리는 이유를 에러로 (잠금 없음)
create or replace function private.require_reader()
returns uuid
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  m private.member_status%rowtype;
begin
  select * into m from private.member_status s where s.user_id = me;
  if not found then
    raise exception 'not_registered';
  end if;
  if m.minor_until is not null and m.minor_until > current_date
     and not exists (select 1 from private.guardian_consents g
                     where g.child_id = me and g.withdrawn_at is null) then
    raise exception 'consent_withdrawn';
  end if;
  if m.suspended_until is not null and m.suspended_until > now() then
    raise exception 'suspended';
  end if;
  if m.terms_version is distinct from private.setting('terms_version') then
    raise exception 'terms_outdated';
  end if;
  if not exists (select 1 from public.profiles p where p.id = me) then
    raise exception 'no_profile';
  end if;
  return me;
end;
$$;
revoke all on function private.require_reader() from public, anon, authenticated;

-- 쓰기 게이트(W): 내 member_status 줄을 먼저 잠그고(같은 사람의 쓰기를 한 줄로 세움), 읽기 게이트와 같은 검사
create or replace function private.require_writer()
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  perform 1 from private.member_status s where s.user_id = me for update;
  if not found then
    raise exception 'not_registered';
  end if;
  perform private.require_reader();
  return me;
end;
$$;
revoke all on function private.require_writer() from public, anon, authenticated;

-- 횟수 제한: (사람, 행동)마다 권고 잠금 → 창 안 횟수가 p_max 이상이면 false (기록 안 함), 아니면 기록하고 true
create or replace function private.take_rate(p_user uuid, p_action text, p_max int, p_window interval)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  n int;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user::text || ':' || p_action, 0));
  select count(*) into n from private.rate_events r
  where r.user_id = p_user and r.action = p_action and r.at > now() - p_window;
  if n >= p_max then
    return false;
  end if;
  insert into private.rate_events (user_id, action) values (p_user, p_action);
  return true;
end;
$$;
revoke all on function private.take_rate(uuid, text, int, interval) from public, anon, authenticated;

-- 두 사람 사이 행동(친구·차단·반응)을 한 줄로 세우는 짝 권고 잠금 (순서와 상관없이 같은 열쇠)
create or replace function private.lock_pair(a uuid, b uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(least(a, b)::text || greatest(a, b)::text, 0));
end;
$$;
revoke all on function private.lock_pair(uuid, uuid) from public, anon, authenticated;

-- 글자 거르기: 금칙어는 항상, 링크·이메일·전화번호는 p_strict 일 때만 (\b 는 PG 에서 백스페이스라 \y 사용)
create or replace function private.check_text(p text, p_strict boolean)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
declare
  s text := coalesce(p, '');
  n text := lower(regexp_replace(coalesce(p, ''), '[^0-9A-Za-z가-힣ㄱ-ㅎㅏ-ㅣ]', '', 'g'));
begin
  if exists (select 1 from private.banned_terms b where position(b.term in n) > 0) then
    raise exception 'text_not_allowed';
  end if;
  if p_strict and (
       s ~ '(?i)(https?://|www\.|[a-z0-9-]+\.(com|net|org|kr|io|ly|me|gg|xyz|link)\y)'
       or s ~* '[^\s@]+@[^\s@]+\.[a-z]{2,}'
       or s ~ '01[016789][- .]?[0-9]{3,4}[- .]?[0-9]{4}') then
    raise exception 'text_not_allowed';
  end if;
end;
$$;
revoke all on function private.check_text(text, boolean) from public, anon, authenticated;

-- 목표 상세값 검사: {} 는 모든 종류에서 허용. 그 밖에는 종류별 허용 키만, 값은 1~100자 문자열
create or replace function private.valid_details(p_type text, d jsonb)
returns boolean
language plpgsql immutable security definer
set search_path = ''
as $$
declare
  allowed text[];
  lf text;
begin
  if d is null or jsonb_typeof(d) <> 'object' then
    return false;
  end if;
  if d = '{}'::jsonb then
    return p_type in ('교재', '앨범', '곡', '릭', '기타');
  end if;
  if exists (select 1 from jsonb_each(d) e
             where jsonb_typeof(e.value) <> 'string'
                or char_length(e.value #>> '{}') not between 1 and 100) then
    return false;
  end if;
  if p_type = '교재' then
    allowed := array['book', 'bookPart'];
  elsif p_type = '앨범' then
    allowed := array['artist', 'album'];
  elsif p_type = '곡' then
    allowed := array['artist', 'album', 'song'];
  elsif p_type = '릭' then
    lf := d ->> 'lickFrom';            -- 릭에 다른 키가 있으면 lickFrom 필수
    if lf = '교재' then
      allowed := array['lickFrom', 'book', 'bookPart'];
    elsif lf = '곡' then
      allowed := array['lickFrom', 'artist', 'song'];
    else
      return false;
    end if;
  else
    return false;                      -- '기타'는 {} 만, 모르는 종류는 거절
  end if;
  return not exists (select 1 from jsonb_object_keys(d) k where k <> all (allowed));
end;
$$;
revoke all on function private.valid_details(text, jsonb) from public, anon, authenticated;

-- ⑤ 프로필 가입 확인 트리거: 나눔 가입(member_status) 전에는 프로필을 만들거나 고칠 수 없음 + 닉네임 금칙어
--    정책이 아니라 트리거라서 000 파일을 다시 실행해도 풀리지 않음
create or replace function private.profiles_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from private.member_status m where m.user_id = new.id) then
    raise exception 'not_registered';
  end if;
  perform private.check_text(new.nickname, false);
  return new;
end;
$$;
revoke all on function private.profiles_guard() from public, anon, authenticated;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function private.profiles_guard();

-- ⑥ 가입과 동의 서버 함수 (앱이 부름)

-- 나눔 가입: 약관 버전 확인 + (만 14세 미만이면) 보호자 동의 토큰 사용
create or replace function public.register_member(p_terms_version text, p_consent_token text default null)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  my_email text;
  tok private.guardian_tokens%rowtype;
begin
  select nullif(btrim(u.email), '') into my_email from auth.users u where u.id = me;
  if my_email is null then
    raise exception 'not_signed_in';           -- 이메일 없는 계정(익명 등)은 가입 불가
  end if;
  if p_terms_version is distinct from private.setting('terms_version') then
    raise exception 'terms_outdated';
  end if;
  if exists (select 1 from private.member_status m where m.user_id = me) then
    raise exception 'already_registered';
  end if;

  if p_consent_token is null then
    begin
      insert into private.member_status (user_id, minor_until, terms_version)
      values (me, null, p_terms_version);
    exception when unique_violation then
      raise exception 'already_registered';      -- 같은 사람이 동시에 두 번 누른 경우
    end;
    return;
  end if;

  if private.setting('minors_enabled') is distinct from 'on' then
    raise exception 'minors_closed';
  end if;
  select * into tok from private.guardian_tokens t
  where t.token_hash = extensions.digest(convert_to(p_consent_token, 'UTF8'), 'sha256')
  for update;
  if not found or tok.expires_at <= now() or tok.guardian_id = me then
    raise exception 'consent_invalid';
  end if;
  if private.email_hash(my_email) = tok.guardian_email_hash then
    raise exception 'guardian_same_email';       -- 스스로 보호자 노릇 방지
  end if;

  begin
    insert into private.member_status (user_id, minor_until, terms_version)
    values (me, tok.minor_until, p_terms_version);
  exception when unique_violation then
    raise exception 'already_registered';
  end;
  insert into private.guardian_consents (child_id, guardian_email_hash, guardian_email_masked, consent_version)
  values (me, tok.guardian_email_hash, tok.guardian_email_masked, tok.consent_version);
  delete from private.guardian_tokens t where t.token_hash = tok.token_hash;

  -- 보호자 확인용 임시 계정은 바로 지움 (그 사람이 회원·프로필이 없을 때만)
  delete from auth.users u
  where u.id = tok.guardian_id
    and u.id <> me
    and u.raw_user_meta_data ->> 'guardian_only' = 'true'
    and not exists (select 1 from private.member_status m where m.user_id = u.id)
    and not exists (select 1 from public.profiles p where p.id = u.id);
end;
$$;
revoke all on function public.register_member(text, text) from public, anon, authenticated;

-- 바뀐 약관에 다시 동의
create or replace function public.accept_terms(p_version text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  perform 1 from private.member_status m where m.user_id = me for update;
  if not found then
    raise exception 'not_registered';
  end if;
  if p_version is distinct from private.setting('terms_version') then
    raise exception 'terms_outdated';
  end if;
  update private.member_status m
  set terms_version = p_version, terms_accepted_at = now()
  where m.user_id = me;
end;
$$;
revoke all on function public.accept_terms(text) from public, anon, authenticated;

-- 보호자 동의: 보호자가 자기 이메일 인증번호로 로그인한 두 번째 세션에서 부름 → 30분·1회용 토큰 (한 번만 보여 줌)
create or replace function public.create_guardian_consent(p_child_birth_ym text, p_consent_version text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  mu date;
  em text;
  tok text;
begin
  if private.setting('minors_enabled') is distinct from 'on' then
    raise exception 'minors_closed';
  end if;
  if p_consent_version is distinct from private.setting('consent_version') then
    raise exception 'invalid_input';
  end if;
  mu := private.minor_until_from(p_child_birth_ym);
  if mu is null then
    raise exception 'invalid_input';
  end if;
  -- 형식이 맞을 때만 아래 계산 (1900년 이전, 아직 안 온 달은 거절)
  if substr(p_child_birth_ym, 1, 4)::int < 1900
     or to_date(p_child_birth_ym || '-01', 'YYYY-MM-DD') > current_date then
    raise exception 'invalid_input';
  end if;
  if mu <= current_date then
    raise exception 'not_minor';
  end if;
  if private.is_minor(me) then
    raise exception 'guardian_is_minor';
  end if;
  select nullif(btrim(u.email), '') into em from auth.users u where u.id = me;
  if em is null then
    raise exception 'invalid_input';
  end if;
  if not private.take_rate(me, 'guardian', 5, interval '1 day') then
    raise exception 'rate_limited';
  end if;
  tok := encode(extensions.gen_random_bytes(24), 'hex');
  insert into private.guardian_tokens (token_hash, guardian_id, guardian_email_hash, guardian_email_masked,
                                       minor_until, consent_version, expires_at)
  values (extensions.digest(convert_to(tok, 'UTF8'), 'sha256'), me, private.email_hash(em),
          private.mask_email(em), mu, p_consent_version, now() + interval '30 minutes');
  return tok;
end;
$$;
revoke all on function public.create_guardian_consent(text, text) from public, anon, authenticated;

-- 나눔 준비 상태 (앱의 준비 단계 화면이 씀)
create or replace function public.my_sharing_status()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  m private.member_status%rowtype;
  g private.guardian_consents%rowtype;
  is_registered boolean;
  is_minor_now boolean;
  consent_alive boolean;
  suspended_text text;
begin
  select * into m from private.member_status s where s.user_id = me;
  is_registered := found;
  select * into g from private.guardian_consents c where c.child_id = me;
  consent_alive := found and g.withdrawn_at is null;
  is_minor_now := is_registered and m.minor_until is not null and m.minor_until > current_date;
  if is_registered and m.suspended_until is not null and m.suspended_until > now() then
    suspended_text := case
      when m.suspended_until = 'infinity'::timestamptz then 'infinity'
      else to_char(m.suspended_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    end;
  end if;
  return jsonb_build_object(
    'registered', is_registered,
    'minor', is_minor_now,
    'minor_until', case when is_registered then to_char(m.minor_until, 'YYYY-MM-DD') end,
    'terms_ok', is_registered and m.terms_version = private.setting('terms_version'),
    'current_terms', private.setting('terms_version'),
    'has_profile', exists (select 1 from public.profiles p where p.id = me),
    'suspended_until', suspended_text,
    'consent_ok', not is_minor_now or consent_alive,
    'guardian_email_masked', g.guardian_email_masked);
end;
$$;
revoke all on function public.my_sharing_status() from public, anon, authenticated;
