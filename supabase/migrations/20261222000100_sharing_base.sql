-- 1.1 나눔 ① 바탕: 스키마, 설정, 회원 상태(member_status), 보호자 동의, 횟수 제한, 금칙어, 도우미 함수,
--               가입 서버 함수(register_member 등), 프로필 가입 확인 트리거
-- 실행 순서: 20261220000000_profiles.sql → 이 파일(100) → 200 → 300
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run. 여러 번 실행해도 안전해요.
-- 이 파일만 다시 실행해도 괜찮아요: 맨 끝에서 이 파일 서버 함수의 실행 권한을 다시 줘요.
-- 1.0 서버라면 000(프로필) 파일이 옛날 것이니 새 000 을 먼저 다시 실행하세요.
--   (잊어도 프로필 보기 정책 "내 프로필만 볼 수 있음" 은 이 파일이 직접 맞춰요)
-- 설계 문서: supabase/SHARING.md (§A)
--
-- 공통 약속
-- - 모든 함수는 search_path 를 비워 두고(set search_path = ''), 이름을 스키마까지 다 적어요.
-- - 앱이 부르는 서버 함수(RPC)는 security definer. 실행 권한은 각 파일 끝에서 그 파일 것만 주고,
--   파일 300 끝에서 전체 허용 목록으로 한 번 더 정리해요.
-- - 앱에 보이는 에러는 raise exception '<코드>' 한 가지 모양 (코드는 SHARING.md §A.8).
-- - 잠금 순서(교착 방지): ⓪ auth.users 줄 KEY SHARE → ① 내 member_status 줄 → ② take_rate 권고 잠금
--                        → ③ lock_pair 짝 잠금 → ④ teams 줄 → ⑤ posts 줄 → ⑥ 그 밖의 줄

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

-- 금칙어 (2~30자, private.norm_text 로 다듬은 모양. 다듬은 문장 안에 들어 있으면 막음)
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

-- 받아 주는 약관·동의 버전인지: 지금 버전(p_current_key) 이거나, 운영자가 적은 목록(p_list_key, 쉼표로 구분)에 있으면 됨
--   목록 설정이 없으면 지금 버전 하나만. 예: 약관을 1.2 로 올리면서 옛 앱(1.1)을 잠시 더 받아 주려면
--   insert into private.settings values ('terms_versions_accepted', '1.1,1.2');
--   옛 버전 회원에게 다시 동의를 받으려면 목록에서 그 버전을 빼면 됨
create or replace function private.version_accepted(p_current_key text, p_list_key text, v text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(btrim(v), '') <> ''
     and (v = private.setting(p_current_key)
          or v = any (select btrim(x)
                      from unnest(string_to_array(coalesce(private.setting(p_list_key), ''), ',')) x))
$$;
revoke all on function private.version_accepted(text, text, text) from public, anon, authenticated;

-- 약관 버전 (모든 게이트가 이것 하나로 판단: can_read, require_reader, my_sharing_status, 가입·재동의)
create or replace function private.terms_accepted(v text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.version_accepted('terms_version', 'terms_versions_accepted', v)
$$;
revoke all on function private.terms_accepted(text) from public, anon, authenticated;

-- 보호자 동의서 버전
create or replace function private.consent_accepted(v text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.version_accepted('consent_version', 'consent_versions_accepted', v)
$$;
revoke all on function private.consent_accepted(text) from public, anon, authenticated;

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
--   + 보호자 동의가 철회된 적 없음 (만 14세가 지났어도 철회되면 멈춤)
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
                      where g.child_id = u and g.withdrawn_at is null))
      and not exists (select 1 from private.guardian_consents g
                      where g.child_id = u and g.withdrawn_at is not null))
$$;
revoke all on function private.is_active(uuid) from public, anon, authenticated;

-- 남의 글을 볼 수 있는 상태인지: is_active + 받아 주는 약관에 동의 + 프로필 있음
create or replace function private.can_read(u uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select private.is_active(u)
     and exists (select 1 from private.member_status m
                 where m.user_id = u and private.terms_accepted(m.terms_version))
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
  if (m.minor_until is not null and m.minor_until > current_date
      and not exists (select 1 from private.guardian_consents g
                      where g.child_id = me and g.withdrawn_at is null))
     or exists (select 1 from private.guardian_consents g
                where g.child_id = me and g.withdrawn_at is not null) then
    raise exception 'consent_withdrawn';
  end if;
  if m.suspended_until is not null and m.suspended_until > now() then
    raise exception 'suspended';
  end if;
  if not private.terms_accepted(m.terms_version) then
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
--   그보다 먼저 내 auth.users 줄을 KEY SHARE 로 (탈퇴와 순서를 맞춰 교착 방지. 로그인 갱신과는 안 부딪힘)
create or replace function private.require_writer()
returns uuid
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  perform 1 from auth.users u where u.id = me for key share;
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

-- 금칙어 비교용으로 다듬기: NFKC(전각 → 반각, 따로 쓴 한글 자모 → 한 글자) → 소문자 → 빈칸·기호·안 보이는 글자 빼기
--   모든 나라 글자(한글·키릴·가나·한자·태국·데바나가리 등)와 숫자는 남김. 서버 언어 설정(LC_CTYPE)과 상관없이
--   같은 결과가 나오게 [:alnum:] 대신 뺄 글자 구역을 직접 적음
create or replace function private.norm_text(p text)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  utf8 constant boolean := pg_catalog.getdatabaseencoding() = 'UTF8';
  s text := coalesce(p, '');
begin
  if utf8 then
    s := normalize(s, NFKC);
  end if;
  s := regexp_replace(lower(s),
    '[\u0001-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u00BF\u00D7\u00F7\u0300-\u036F\u0964\u0965'
    '\u0E4F\u0E5A\u0E5B\u115F\u1160\u1680\u180E\u2000-\u206F\u20A0-\u20FF\u2100-\u214F\u2190-\u2BFF'
    '\u2E00-\u2E7F\u3000-\u3004\u3008-\u3020\u3030\u3036\u3037\u303D-\u303F\u30FB\u3164\uE000-\uF8FF'
    '\uFE00-\uFE1F\uFE30-\uFE6F\uFEFF\uFFA0\uFFF9-\uFFFD\U0001F000-\U0001FAFF\U000E0000-\U000E007F'
    '\U000E0100-\U000E01EF]',
    '', 'g');
  if utf8 then
    s := normalize(s, NFKC);      -- 뺀 글자 사이에 끼어 있던 자모가 다시 한 글자로 붙게
  end if;
  return s;
end;
$$;
revoke all on function private.norm_text(text) from public, anon, authenticated;

-- 금칙어 표를 새 다듬기 방식으로 다시 맞춤 (같은 모양이 되면 하나만 남김. 여러 번 실행해도 같음)
insert into private.banned_terms (term)
select distinct private.norm_text(b.term) from private.banned_terms b
where char_length(private.norm_text(b.term)) between 2 and 30
on conflict do nothing;
delete from private.banned_terms b where b.term <> private.norm_text(b.term);

-- 글자 거르기: 금칙어는 항상, 링크·이메일·전화번호는 p_strict 일 때만 (\b 는 PG 에서 백스페이스라 \y 사용)
--   먼저 NFKC 로 맞춰서 전각 숫자(０１０)·따로 쓴 자모로 피해 가지 못하게 함.
--   안 보이는 글자·글 방향 바꾸는 글자(U+202E 등)는 어느 칸이든 거절
create or replace function private.check_text(p text, p_strict boolean)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
declare
  s text := coalesce(p, '');
  n text;
begin
  if pg_catalog.getdatabaseencoding() = 'UTF8' then
    s := normalize(s, NFKC);
  end if;
  if s ~ '[\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF]' then
    raise exception 'text_not_allowed';
  end if;
  n := private.norm_text(s);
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

-- ⑤ 프로필 가입 확인 트리거: 나눔 가입(member_status) 전에는 프로필을 만들거나 고칠 수 없음
--    + 닉네임 거르기(금칙어·전화번호) + 악기 칸 거르기 (둘 다 바뀔 때만: 예전 값 때문에 다른 칸 고치기가 막히지 않게)
--    + 본인이 닉네임·악기를 바꿀 때 동의 철회·정지 중이면 막음 (운영자 postgres 는 auth.uid() 가 없어 통과)
--    정책이 아니라 트리거라서 000 파일을 다시 실행해도 풀리지 않음
create or replace function private.profiles_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  m private.member_status%rowtype;
begin
  select * into m from private.member_status s where s.user_id = new.id;
  if not found then
    raise exception 'not_registered';
  end if;
  if auth.uid() is not null and auth.uid() = new.id
     and (tg_op = 'INSERT' or new.nickname is distinct from old.nickname
          or new.instrument is distinct from old.instrument) then
    -- 읽기 게이트(require_reader)와 같은 순서: 동의 철회 → 정지
    if (m.minor_until is not null and m.minor_until > current_date
        and not exists (select 1 from private.guardian_consents g
                        where g.child_id = new.id and g.withdrawn_at is null))
       or exists (select 1 from private.guardian_consents g
                  where g.child_id = new.id and g.withdrawn_at is not null) then
      raise exception 'consent_withdrawn';
    end if;
    if m.suspended_until is not null and m.suspended_until > now() then
      raise exception 'suspended';
    end if;
  end if;
  -- 닉네임: 처음 만들 때와 바꿀 때만 (예전 닉네임 때문에 악기 고치기가 막히지 않게)
  --   금칙어 + 전화번호 모양(01012345678) 까지 엄격하게. 밑줄을 빼고 봐서 010_1234_5678 로 피해 가지 못하게 함
  --   형식(000 의 nickname_format)이 틀린 닉네임은 금칙어만 보고, 형식 오류는 표 검사가 23514 로 알림
  if tg_op = 'INSERT' or new.nickname is distinct from old.nickname then
    if new.nickname ~ '^[가-힣A-Za-z0-9_]{2,12}$' then
      perform private.check_text(replace(new.nickname, '_', ''), true);
    else
      perform private.check_text(new.nickname, false);
    end if;
  end if;
  if tg_op = 'INSERT' or new.instrument is distinct from old.instrument then
    if new.instrument ~ '[[:cntrl:]]' then
      raise exception 'invalid_input';
    end if;
    perform private.check_text(new.instrument, true);
  end if;
  return new;
end;
$$;
revoke all on function private.profiles_guard() from public, anon, authenticated;

drop trigger if exists profiles_guard on public.profiles;
create trigger profiles_guard before insert or update on public.profiles
  for each row execute function private.profiles_guard();

-- 프로필 보기 정책: 000 과 똑같이 "내 프로필만" (1.0 서버에서 000 을 다시 실행하지 않았어도 남의 프로필이 안 보이게)
drop policy if exists "로그인한 사람은 프로필을 볼 수 있음" on public.profiles;
drop policy if exists "내 프로필만 볼 수 있음" on public.profiles;
create policy "내 프로필만 볼 수 있음" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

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
  if not private.terms_accepted(p_terms_version) then
    raise exception 'app_outdated';            -- 앱이 모르는(옛) 약관 버전 → 앱 업데이트 필요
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
  if not private.terms_accepted(p_version) then
    raise exception 'app_outdated';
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
  if not private.consent_accepted(p_consent_version) then
    raise exception 'app_outdated';            -- 앱이 모르는(옛) 동의서 버전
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
  -- 시간이 지난 토큰은 여기서 같이 지움 (매일 청소를 기다리지 않게. 보호자 이메일 흔적을 오래 두지 않기)
  delete from private.guardian_tokens t where t.expires_at <= now();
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
  consent_gone boolean;
  suspended_text text;
begin
  select * into m from private.member_status s where s.user_id = me;
  is_registered := found;
  select * into g from private.guardian_consents c where c.child_id = me;
  consent_alive := found and g.withdrawn_at is null;
  consent_gone := found and g.withdrawn_at is not null;   -- 철회됐으면 만 14세가 지났어도 멈춤 (is_active 와 같음)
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
    'terms_ok', is_registered and private.terms_accepted(m.terms_version),
    'current_terms', private.setting('terms_version'),
    'has_profile', exists (select 1 from public.profiles p where p.id = me),
    'suspended_until', suspended_text,
    'consent_ok', (not is_minor_now or consent_alive) and not consent_gone,
    'guardian_email_masked', g.guardian_email_masked);
end;
$$;
revoke all on function public.my_sharing_status() from public, anon, authenticated;

-- ⑦ 이 파일 서버 함수의 실행 권한 (위에서 함수마다 권한을 뺐으니, 이 파일만 다시 실행해도 앱이 멈추지 않게 다시 줌)
--    전체 허용 목록 정리는 파일 300 끝에서 한 번 더
grant execute on function
  public.register_member(text, text),
  public.accept_terms(text),
  public.create_guardian_consent(text, text),
  public.my_sharing_status()
to authenticated;
