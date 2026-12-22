-- 진짜 Supabase 처럼: 마이그레이션을 실행하는 사람(대시보드의 postgres)은 슈퍼유저가 아니고, auth·storage 표의 주인도 아님
--   run.sh 의 '호스팅 흉내' 묶음이 가짜 Supabase 를 만든 바로 뒤에 (슈퍼유저로) 실행. 마이그레이션은 pp_dash 로 실행
--   → 슈퍼유저만 되는 문장(auth.users 의 트리거 지우기 등)이 마이그레이션에 들어가면 여기서 실패
do $$
declare
  r record;
begin
  for r in select x from unnest(array['supabase_auth_admin', 'supabase_storage_admin', 'pp_dash']) x
           where not exists (select 1 from pg_roles where rolname = x) loop
    execute format('create role %I nosuperuser', r.x);
  end loop;
end $$;
alter role pp_dash login createrole bypassrls;
-- storage.objects 정책: Supabase 는 postgres 도 만들 수 있게 따로 허용함 → 여기서는 주인 역할을 빌려줌
grant supabase_storage_admin to pp_dash;

do $$
declare
  r record;
begin
  for r in select c.oid::regclass as t, n.nspname as n from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname in ('auth', 'storage') and c.relkind = 'r' loop
    execute format('alter table %s owner to %I', r.t, 'supabase_' || r.n || '_admin');
  end loop;
end $$;
grant all on schema auth to supabase_auth_admin;
grant all on schema storage to supabase_storage_admin;
grant usage on schema auth, storage to pp_dash with grant option;
grant all on all tables in schema auth, storage to pp_dash;            -- 트리거 만들기까지 (지우기는 주인만)
grant all on all routines in schema auth, storage to pp_dash;
do $$ begin
  if to_regnamespace('extensions') is not null then
    execute 'grant all on schema extensions to pp_dash with grant option';
  end if;
  execute format('alter database %I owner to pp_dash', current_database());   -- Supabase 도 DB(와 public 스키마)의 주인은 postgres
end $$;
-- 확장(pg_net·vault)이 만든 것은 postgres 가 쓸 수 있음 (09 테스트가 가짜 net·vault 를 만듦)
alter default privileges for role postgres grant usage on schemas to pp_dash;
alter default privileges for role postgres grant all on tables to pp_dash;
