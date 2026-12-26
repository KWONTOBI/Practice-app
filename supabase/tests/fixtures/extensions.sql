-- 이 컨테이너에 없는 확장(pg_cron·pg_net·Vault)을 가짜로 (run.sh 의 '알림 켜기' 묶음). 이름·인자·칸은 진짜와 같게
--   pg_cron: https://github.com/citusdata/pg_cron · pg_net: https://github.com/supabase/pg_net · Vault: https://supabase.com/docs/guides/database/vault
create schema cron;
create table cron.job (jobid bigint generated always as identity primary key, schedule text, command text, active boolean default true, jobname text unique);
create table cron.job_run_details (jobid bigint, runid bigint, status text, return_message text, start_time timestamptz, end_time timestamptz);
create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
  insert into cron.job (jobname, schedule, command) values ($1, $2, $3)
  on conflict (jobname) do update set schedule = excluded.schedule, command = excluded.command returning jobid
$$;
create schema net;
create table net._http_response (id bigint, status_code int, content_type text, headers jsonb, content text, timed_out boolean,
                                 error_msg text, created timestamptz not null default now());
create table net.http_request_queue (id bigint, method text, url text, headers jsonb, body bytea, timeout_milliseconds int);
create table net.sent (n bigint generated always as identity, url text, body jsonb);
create function net.http_post(url text, body jsonb default '{}', params jsonb default '{}',
                              headers jsonb default '{"Content-Type": "application/json"}', timeout_milliseconds int default 2000)
returns bigint language plpgsql as $$
declare v bigint;
begin insert into net.sent (url, body) values (url, body) returning n into v; return v; end $$;
create schema vault;
create table vault.box (name text, decrypted_secret text);
create view vault.decrypted_secrets as select name, decrypted_secret from vault.box;
