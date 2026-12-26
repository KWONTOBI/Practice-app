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
create index if not exists member_status_suspended on private.member_status (suspended_until)
  where suspended_until is not null;                  -- 피드가 정지된 사람을 빨리 찾게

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
create index if not exists guardian_consents_withdrawn on private.guardian_consents (child_id)
  where withdrawn_at is not null;                     -- 피드가 동의 철회된 사람을 빨리 찾게

-- 횟수 제한 기록 (2일 지나면 정리)
create table if not exists private.rate_events (
  user_id uuid not null references auth.users (id) on delete cascade,
  action text not null,
  at timestamptz not null default now()
);
alter table private.rate_events enable row level security;
create index if not exists rate_events_user_action_at on private.rate_events (user_id, action, at);

-- 금칙어 (1~30자, 다듬은 모양으로 저장). how = 비교하는 방법
--   loose: 띄어쓰기·숫자 사이 기호까지 무시하고 문장 어디든 (사칭 막기용. 짧은 낱말에 쓰면 '매일 베이스' 같은 멀쩡한 말도 막힘)
--   part : 한 낱말 안 어디든 ('개새끼야'처럼 뒤에 글자가 붙는 말)
--   word : 낱말 전체가 똑같을 때만 (다른 낱말 속에 우연히 들어 있을 수 있는 짧은 말)
--   allow: 막지 않는 말 (예외. part·word 검사 전에 문장에서 빼 둠)
--   off  : 꺼 둔 금칙어 (지우면 목록 파일을 다시 실행할 때 돌아와서, 지우는 대신 꺼 둠)
create table if not exists private.banned_terms (
  term text primary key
);
alter table private.banned_terms add column if not exists how text not null default 'loose'
  check (how in ('loose', 'part', 'word', 'allow', 'off'));
alter table private.banned_terms drop constraint if exists banned_terms_term_check;
alter table private.banned_terms add constraint banned_terms_term_check
  check (term = lower(term) and char_length(term) between 1 and 30);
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
  begin
    insert into private.rate_events (user_id, action) values (p_user, p_action);
  exception when foreign_key_violation then
    raise exception 'not_signed_in';   -- 바로 그 순간 다른 기기에서 탈퇴함
  end;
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

-- 금칙어를 낱말로 견주기 위해 다듬기: NFKC → 소문자 → 기호·숫자는 빈칸 하나로 (글자에 덧붙는 표시는 그냥 뺌)
--   → 한 글자씩 띄어 쓴 것은 다시 붙임 ('f u c k' → 'fuck', '씨 발' → '씨발'. '날씨 발라드'는 그대로 두 낱말)
create or replace function private.norm_words(p text)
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
  s := regexp_replace(lower(s), '[\u00AD\u0300-\u036F\u115F\u1160\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F'
    '\u20D0-\u20FF\u3164\uFE00-\uFE0F\uFEFF\uFFA0\U000E0000-\U000E01EF]', '', 'g');
  s := regexp_replace(s,
    '[\u0001-\u0040\u005B-\u0060\u007B-\u00BF\u00D7\u00F7\u0964\u0965\u0E4F\u0E5A\u0E5B\u1680\u2000-\u206F\u20A0-\u20CF'
    '\u2100-\u214F\u2190-\u2BFF\u2E00-\u2E7F\u3000-\u3004\u3008-\u3020\u3030\u3036\u3037\u303D-\u303F\u30FB\uE000-\uF8FF'
    '\uFE10-\uFE1F\uFE30-\uFE6F\uFFF9-\uFFFD\U0001F000-\U0001FAFF]+',
    ' ', 'g');
  s := regexp_replace(s, '(?<=(^| )[^ ]) (?=[^ ]( |$))', '', 'g');
  if utf8 then
    s := normalize(s, NFKC);
  end if;
  return btrim(s, ' ');
end;
$$;
revoke all on function private.norm_words(text) from public, anon, authenticated;

-- 문장에 걸리는 금칙어 찾기. 운영자가 "왜 막혔지?" 볼 때도 씀: select * from private.find_banned('문장');
create or replace function private.find_banned(p text)
returns table (term text, how text)
language plpgsql stable security definer
set search_path = ''
as $$
declare
  whole constant text := private.norm_text(p);
  w text := private.norm_words(p);
  ok text;
begin
  for ok in select b.term from private.banned_terms b where b.how = 'allow' order by char_length(b.term) desc, b.term loop
    w := replace(w, ok, ' ');
  end loop;
  w := ' ' || w || ' ';
  return query
    select b.term, b.how from private.banned_terms b
    where (b.how = 'loose' and position(b.term in whole) > 0)
       or (b.how = 'part' and position(b.term in w) > 0)
       or (b.how = 'word' and position(' ' || b.term || ' ' in w) > 0);
end;
$$;
revoke all on function private.find_banned(text) from public, anon, authenticated;

-- 띄어쓰기를 무시하는(loose) 금칙어를 새 다듬기 방식으로 다시 맞춤 (같은 모양이 되면 하나만 남김. 여러 번 실행해도 같음)
insert into private.banned_terms (term)
select distinct private.norm_text(b.term) from private.banned_terms b
where b.how = 'loose' and char_length(private.norm_text(b.term)) between 2 and 30
on conflict do nothing;
delete from private.banned_terms b where b.how = 'loose' and b.term <> private.norm_text(b.term);

-- 글자 거르기: 금칙어·안 보이는 글자는 항상, 링크·이메일·전화번호는 p_strict 일 때만 (\b 는 PG 에서 백스페이스라 \y 사용)
--   먼저 NFKC 로 맞춰서 전각 숫자(０１０)·따로 쓴 자모로 피해 가지 못하게 함
--   - 안 보이는 글자(폭 없는 글자·글 방향 바꾸기·한글 채움 문자·점자 빈칸·꼬리표 글자·빈 음표 머리·물건 자리 글자 등)는 어느 칸이든 거절
--   - 그림글자 모양 고르기(U+FE0F 등)는 다른 글자 바로 뒤에 하나만 (♥️ 는 되고, 그것만 있거나 여러 개면 거절)
--   - 무언가 적었는데 보이는 글자가 하나도 없으면(특수 빈칸만 등) invalid_input. 진짜 빈칸(space)만이면 부르는 쪽이 검사
create or replace function private.check_text(p text, p_strict boolean)
returns void
language plpgsql stable security definer
set search_path = ''
as $$
declare
  utf8 constant boolean := pg_catalog.getdatabaseencoding() = 'UTF8';
  s text := coalesce(p, '');
  -- 전화번호 숫자 사이에 끼우는 것: 빈칸·기호·그림글자·줄 모양 글자(ㅡ ー 一)
  sep constant text := '[\u0001-\u002F\u003A-\u0040\u005B-\u0060\u007B-\u00BF\u1173\u2000-\u206F\u2190-\u2BFF'
                       '\u3000-\u303F\u30FB\u30FC\u4E00\U0001F000-\U0001FAFF]*';
begin
  if utf8 then
    s := normalize(s, NFKC);
  end if;
  if s ~ ('[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800'
          '\u3164\uFEFF\uFFA0\uFFF0-\uFFFC\U00013430-\U00013442\U0001BCA0-\U0001BCA3\U0001D159\U0001D173-\U0001D17A'
          '\U000E0000-\U000E00FF\U000E01F0-\U000E0FFF]')
     or s ~ '(^|[\s\uFE00-\uFE0F\U000E0100-\U000E01EF])[\uFE00-\uFE0F\U000E0100-\U000E01EF]' then
    raise exception 'text_not_allowed';
  end if;
  if btrim(p) <> '' and s !~ ('[^\s\u0001-\u0020\u007F-\u00A0\u0300-\u036F\u1680\u1AB0-\u1AFF\u1DC0-\u1DFF\u2000-\u200A'
                              '\u2028\u2029\u202F\u205F\u20D0-\u20FF\u3000\uE000-\uF8FF\uFE20-\uFE2F]') then
    raise exception 'invalid_input';
  end if;
  if exists (select 1 from private.find_banned(s)) then
    raise exception 'text_not_allowed';
  end if;
  if p_strict then
    if utf8 then
      -- 다른 나라 숫자(٠١٠ 등)·동그라미 숫자(⓿❶➀➊⓵) → 0-9, 고리점(。) → 점. NFKC 가 안 바꿔 줌. 배열은 각 나라 숫자 0 의 코드
      s := translate(s,
        (select string_agg(chr(z + d), '' order by z, d) || '⓿❶❷❸❹❺❻❼❽❾➀➁➂➃➄➅➆➇➈➊➋➌➍➎➏➐➑➒⓵⓶⓷⓸⓹⓺⓻⓼⓽' || chr(12290)
         from unnest(array[1632, 1776, 1984, 2406, 2534, 2662, 2790, 2918, 3046, 3174, 3302, 3430, 3558, 3664, 3792,
                           3872, 4160, 4240, 6112, 6160, 6470, 6608, 6784, 6800, 6992, 7088, 7232, 7248, 42528, 43216,
                           43264, 43472, 43504, 43600, 44016]) z, generate_series(0, 9) d),
        repeat('0123456789', 36) || repeat('123456789', 3) || '.');
      -- 숫자에 덧붙인 모양 글자(0️⃣ 의 뒤 두 글자, 취소선 등)는 빼고 봄
      s := regexp_replace(s, '[\u0300-\u036F\u20D0-\u20FF\uFE00-\uFE0F\U000E0100-\U000E01EF]', '', 'g');
    end if;
    -- 주소: 끝(com 등) 바로 뒤가 영문·숫자만 아니면 됨 → 'naver.com에서' 처럼 조사·다른 글자가 붙어도 걸림
    --   (\y 는 한글·가나·키릴 글자도 낱말로 봐서 안 됨. 'No.1.commence', 'Mt.Melodía' 는 괜찮음)
    if s ~ '(?i)(https?://|www\.|[a-z0-9-]+\.(com|net|org|kr|io|ly|me|gg|xyz|link)(?![a-z0-9À-ɏ]))'
       or s ~* '[^\s@]+@[^\s@]+\.[a-z]{2,}'
       -- 휴대폰 번호 (이어 쓴 것도, 사이에 기호를 몇 개 끼운 것도). 모두 바로 앞이 숫자면 아님
       --   → 'BWV 1010 1011 1012', '2019-2018-2017', ISBN '9780193727274' 은 괜찮음
       or s ~ ('(^|[^0-9])01[016789]' || sep || '[0-9]{3,4}' || sep || '[0-9]{4}')
       -- 두 자리씩 띄운 것 (010-12-34-56-78)
       or s ~ ('(^|[^0-9])010(' || rtrim(sep, '*') || '+[0-9]{2}){4}(?![0-9])')
       -- 나라 번호 82: 앞에 + 나 00 이 있으면 어떤 휴대폰 번호든, 없으면 010 번호만
       --   ('82 16 120 2026', 'BPM 82-10-100-1000' 같은 빠르기·날짜는 괜찮음)
       or s ~ ('(\+|(^|[^0-9])00)' || sep || '82' || sep || '(0' || sep || ')?1' || sep || '[016789]'
               || sep || '[0-9]{3,4}' || sep || '[0-9]{4}')
       or s ~ ('(^|[^0-9])82' || sep || '(0' || sep || ')?10' || sep || '[0-9]{4}' || sep || '[0-9]{4}') then
      raise exception 'text_not_allowed';
    end if;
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
    exception
      when unique_violation then
        raise exception 'already_registered';    -- 같은 사람이 동시에 두 번 누른 경우
      when foreign_key_violation then
        raise exception 'not_signed_in';         -- 바로 그 순간 계정이 지워짐 (탈퇴·매일 정리)
    end;
    return;
  end if;

  if private.setting('minors_enabled') is distinct from 'on' then
    raise exception 'minors_closed';
  end if;
  select * into tok from private.guardian_tokens t
  where t.token_hash = extensions.digest(convert_to(p_consent_token, 'UTF8'), 'sha256')
  for update;
  if not found or tok.expires_at <= now() then
    raise exception 'consent_invalid';
  end if;
  if tok.guardian_id = me or private.email_hash(my_email) = tok.guardian_email_hash then
    raise exception 'guardian_same_email';       -- 스스로 보호자 노릇 방지 (아이가 보호자 이메일로 로그인한 경우도)
  end if;

  begin
    insert into private.member_status (user_id, minor_until, terms_version)
    values (me, tok.minor_until, p_terms_version);
  exception
    when unique_violation then
      raise exception 'already_registered';
    when foreign_key_violation then
      raise exception 'not_signed_in';
  end;
  insert into private.guardian_consents (child_id, guardian_email_hash, guardian_email_masked, consent_version)
  values (me, tok.guardian_email_hash, tok.guardian_email_masked, tok.consent_version);
  delete from private.guardian_tokens t where t.token_hash = tok.token_hash;

  -- 보호자 확인용 임시 계정은 바로 지움 (그 사람이 회원·프로필이 없을 때만)
  --   계정 줄을 먼저 잠그고 나서 확인: 보호자도 바로 이 순간 가입 중이면 끝나길 기다렸다가 회원인 것을 보고 안 지움
  perform 1 from auth.users u where u.id = tok.guardian_id for update;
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
  --   지금 다른 곳에서 쓰는 중인 토큰은 건너뜀 (그 가입이 보호자 계정 줄을 기다릴 수 있어서: 교착 방지)
  delete from private.guardian_tokens t where t.token_hash in (
    select x.token_hash from private.guardian_tokens x where x.expires_at <= now() for update skip locked);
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
