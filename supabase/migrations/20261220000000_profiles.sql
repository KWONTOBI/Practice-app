-- 3단계: 회원 프로필 (닉네임 + 주 악기) 와 회원 탈퇴
-- Supabase 대시보드 → SQL Editor 에 통째로 붙여넣고 Run 하면 됩니다. (여러 번 실행해도 안전)
-- 1.1부터: 이 파일을 다시 실행했다면 20261222000100·200·300도 이어서 다시 실행하세요.

-- ① 프로필 표: 로그인한 사람(auth.users) 한 명당 한 줄
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade, -- 회원이 지워지면 프로필도 같이 지워짐
  nickname text not null,
  instrument text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- 앱(src/auth/profile.ts)과 같은 규칙: 한글·영문·숫자·밑줄(_) 2~12자
  constraint nickname_format check (nickname ~ '^[가-힣A-Za-z0-9_]{2,12}$'),
  constraint instrument_length check (char_length(btrim(instrument)) between 1 and 20)
);

-- 닉네임은 대소문자 구분 없이 하나만 (Kim 과 kim 은 같은 닉네임)
create unique index if not exists profiles_nickname_unique on public.profiles (lower(nickname));

-- 고칠 때마다 updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ② 행 단위 보안(RLS): 이걸 켜야 남의 프로필을 고치거나 지울 수 없음
alter table public.profiles enable row level security;

-- 1.1: 예전의 "로그인한 사람은 모두 볼 수 있음" 정책은 지우고, 내 프로필만 직접 볼 수 있게 좁힘
--      (남의 닉네임은 피드·친구·팀 서버 함수로만 보여 줌 → 닉네임 전체 목록 빼가기 방지)
drop policy if exists "로그인한 사람은 프로필을 볼 수 있음" on public.profiles;
drop policy if exists "내 프로필만 볼 수 있음" on public.profiles;
create policy "내 프로필만 볼 수 있음" on public.profiles
  for select to authenticated using ((select auth.uid()) = id);

drop policy if exists "내 프로필만 만들 수 있음" on public.profiles;
create policy "내 프로필만 만들 수 있음" on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists "내 프로필만 고칠 수 있음" on public.profiles;
create policy "내 프로필만 고칠 수 있음" on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- 로그인 안 한 사람(anon)은 아무것도 못 하고, 로그인한 사람도 보기(내 것만)·만들기·고치기만 (지우기는 탈퇴 함수로만)
-- 1.1: 만들기·고치기 전에 나눔 가입(member_status)을 했는지는 private.profiles_guard 트리거가 확인 (파일 100)
revoke all on public.profiles from anon, authenticated;
grant select, insert, update on public.profiles to authenticated;

-- ③ 회원 탈퇴: 앱에서는 관리자 키 없이 계정을 지울 수 없어서, "나 자신만" 지우는 함수를 서버에 둠
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer -- 이 함수만 관리자 권한으로 실행 (안에서 auth.uid() 본인만 지움)
set search_path = ''
as $$
declare
  me uuid := auth.uid();
begin
  if me is null then
    raise exception 'not_signed_in';
  end if;
  -- 탈퇴는 한 번에 한 명씩: 친구·신고로 이어진 두 사람이 동시에 탈퇴할 때 서로의 줄을 거꾸로 잠그는 교착 방지 (1.1)
  perform pg_advisory_xact_lock(hashtextextended('delete_my_account', 0));
  delete from auth.users where id = me; -- 프로필은 on delete cascade 로 같이 지워짐 (1.1: 팀 넘기기는 auth.users 삭제 트리거가 함)
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
