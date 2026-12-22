-- 가짜 Supabase (테스트 전용, 실제 서버에는 절대 실행하지 마세요)
-- run.sh 가 빈 PostgreSQL 16 에 이 파일을 먼저 넣고, 그다음 마이그레이션을 실행해요.
--
-- 실제 Supabase 와 다른 점 (일부러 그런 것 포함)
-- 1) public 스키마에 anon·authenticated 의 CREATE 권한을 줌 (실제보다 느슨하게 → 파일 300의 revoke 를 검사)
-- 2) 기본 권한으로 새 표·시퀀스·함수에 anon·authenticated·service_role 모두 ALL (실제와 같게 → revoke 빠뜨리면 잡힘)
-- 3) auth.users 는 꼭 필요한 열만 있음 (id, email, raw_user_meta_data, is_anonymous, created_at)
-- 4) auth.uid() 는 빈 문자열('')도 null 로 봄 (트랜잭션이 끝난 뒤 설정값이 ''로 남는 경우 대비)
-- 5) storage.objects.owner 에 auth.users FK 없음 (최신 Supabase 와 같음. 예전 프로젝트엔 FK 가 있었음 → A.9 트리거가 owner 를 먼저 비워서 둘 다 괜찮음)
-- 6) 저장소 API 대신 storage_mock 함수(업로드·서명 가능 여부·지우기·목록)를 씀. 실제 API 의 eTag·버전 처리는 없음
-- 7) buckets 는 RLS 없이 anon·authenticated 가 읽을 수 있음 (업로드 흉내가 크기·형식 한도를 읽어야 해서)
-- 8) pg_cron, pg_net, vault 없음 (조건부 코드가 건너뛰는지 확인)
-- 9) auth.audit_log_entries 는 꼭 필요한 열만 (instance_id, id, payload, created_at, ip_address)

-- ① 역할
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin noinherit;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin noinherit bypassrls;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticator') then
    create role authenticator login noinherit;
  end if;
end $$;
grant anon, authenticated, service_role to authenticator;

-- ② public 스키마 권한 (실제보다 느슨하게)
grant usage on schema public to anon, authenticated, service_role;
grant create on schema public to anon, authenticated;

-- ③ Supabase 기본 권한 흉내: postgres 가 만드는 새 표·시퀀스·함수는 세 역할 모두 사용 가능
alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges for role postgres in schema public grant all on functions to anon, authenticated, service_role;

-- ④ extensions 스키마 (pgcrypto 는 마이그레이션이 여기에 설치)
create schema if not exists extensions;
grant usage on schema extensions to anon, authenticated, service_role;

-- ⑤ auth 스키마
create schema if not exists auth;
grant usage on schema auth to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb default '{}'::jsonb,
  is_anonymous boolean not null default false,
  created_at timestamptz default now()
);

-- 로그인 기록 (실제 Supabase Auth 가 쓰는 표의 꼭 필요한 열만. auth.users FK 없음 → purge_all 이 정리)
create table if not exists auth.audit_log_entries (
  instance_id uuid,
  id uuid primary key default gen_random_uuid(),
  payload json,
  created_at timestamptz default now(),
  ip_address varchar(64) not null default ''
);

create or replace function auth.jwt() returns jsonb
language sql stable
as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;

create or replace function auth.uid() returns uuid
language sql stable
as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''),
                         auth.jwt() ->> 'sub'), '')::uuid
$$;

create or replace function auth.role() returns text
language sql stable
as $$
  select nullif(coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                         auth.jwt() ->> 'role'), '')::text
$$;

-- ⑥ storage 스키마
create schema if not exists storage;
grant usage on schema storage to anon, authenticated, service_role;

create table if not exists storage.buckets (
  id text primary key,
  name text not null unique,
  owner uuid,
  public boolean default false,
  file_size_limit bigint,
  allowed_mime_types text[],
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table if not exists storage.objects (
  id uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name text,
  owner uuid,                              -- auth.users FK 없음 (SHARING.md A.10)
  owner_id text,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  last_accessed_at timestamptz default now(),
  metadata jsonb,
  user_metadata jsonb,
  version text,
  unique (bucket_id, name)
);

alter table storage.objects enable row level security;
grant all on storage.objects to anon, authenticated, service_role;
grant select on storage.buckets to anon, authenticated, service_role;

-- 실제 Supabase 와 같은 모양의 경로 도우미
create or replace function storage.foldername(name text) returns text[]
language plpgsql immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[1:array_length(_parts, 1) - 1];
end
$$;

create or replace function storage.filename(name text) returns text
language plpgsql immutable
as $$
declare
  _parts text[];
begin
  select string_to_array(name, '/') into _parts;
  return _parts[array_length(_parts, 1)];
end
$$;

create or replace function storage.extension(name text) returns text
language plpgsql immutable
as $$
declare
  _parts text[];
  _filename text;
begin
  select string_to_array(name, '/') into _parts;
  select _parts[array_length(_parts, 1)] into _filename;
  return reverse(split_part(reverse(_filename), '.', 1));
end
$$;

-- 실제 Supabase 처럼 SQL 로 저장소 줄을 직접 지우지 못하게 막음 (저장소 API 만 플래그를 켜고 지움)
create or replace function storage.protect_delete() returns trigger
language plpgsql
as $$
begin
  if coalesce(current_setting('storage.allow_delete_query', true), '') <> 'true' then
    raise exception 'direct deletion from storage tables is not allowed';
  end if;
  return null;
end
$$;

drop trigger if exists protect_objects_delete on storage.objects;
create trigger protect_objects_delete before delete on storage.objects
  for each statement execute function storage.protect_delete();
drop trigger if exists protect_buckets_delete on storage.buckets;
create trigger protect_buckets_delete before delete on storage.buckets
  for each statement execute function storage.protect_delete();

-- ⑦ 저장소 API 흉내 (호출한 사람 권한 = invoker 로 실행 → RLS 정책이 그대로 적용됨)
create schema if not exists storage_mock;
grant usage on schema storage_mock to anon, authenticated;

-- 업로드: 크기·형식 한도는 API 가 먼저 검사 (413·415), 그다음 RLS 아래에서 줄 넣기
create or replace function storage_mock.upload(p_bucket text, p_path text, p_mime text, p_size bigint,
                                               p_upsert boolean default false)
returns void
language plpgsql
as $$
declare
  b storage.buckets%rowtype;
begin
  select * into b from storage.buckets where id = p_bucket;
  if not found then
    raise exception 'storage_404';
  end if;
  if b.file_size_limit is not null and p_size > b.file_size_limit then
    raise exception 'storage_413';
  end if;
  if b.allowed_mime_types is not null
     and not (lower(split_part(p_mime, ';', 1)) = any (b.allowed_mime_types)) then
    raise exception 'storage_415';
  end if;
  if p_upsert then
    insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
    values (p_bucket, p_path, auth.uid(), auth.uid()::text,
            jsonb_build_object('size', p_size, 'mimetype', p_mime, 'eTag', md5(p_path || p_size)))
    on conflict (bucket_id, name) do update
      set metadata = excluded.metadata, owner = excluded.owner, owner_id = excluded.owner_id,
          updated_at = now();
  else
    insert into storage.objects (bucket_id, name, owner, owner_id, metadata)
    values (p_bucket, p_path, auth.uid(), auth.uid()::text,
            jsonb_build_object('size', p_size, 'mimetype', p_mime, 'eTag', md5(p_path || p_size)));
  end if;
end
$$;

-- 서명 주소를 만들 수 있나 = RLS 아래에서 그 줄이 보이나
create or replace function storage_mock.can_sign(p_bucket text, p_path text) returns boolean
language sql
as $$
  select exists (select 1 from storage.objects o where o.bucket_id = p_bucket and o.name = p_path)
$$;

-- 지우기: 저장소 API 처럼 플래그를 이 트랜잭션에서만 켜고 RLS 아래에서 지운 뒤, 다시 끔
create or replace function storage_mock.remove(p_bucket text, p_paths text[]) returns int
language plpgsql
as $$
declare
  n int;
begin
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects o where o.bucket_id = p_bucket and o.name = any (p_paths);
  get diagnostics n = row_count;
  perform set_config('storage.allow_delete_query', 'false', true);
  return n;
end
$$;

create or replace function storage_mock.list(p_bucket text, p_prefix text) returns setof text
language sql
as $$
  select o.name from storage.objects o
  where o.bucket_id = p_bucket and o.name like p_prefix || '%'
  order by o.name
$$;

grant execute on all functions in schema storage_mock to anon, authenticated;
