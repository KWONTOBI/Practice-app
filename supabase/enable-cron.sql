-- 매일 자동 정리 켜기 (SQL 5개를 먼저 실행한 뒤에. 여러 번 실행해도 안전해요)
-- 하는 일: 예약 기능(pg_cron)을 켜고, 매일 한국 시간 새벽 3시 23분(UTC 18:23)에 private.purge_all() 을 부름
--   → 올리다 만 글(24시간), 오래된 신고 기록(1년)·로그인 기록(90일), 가입을 안 마친 계정을 지움
--   그리고 아침 9시·밤 9시에 아직 확인 안 한 신고를 다시 알림 (신고 알림을 켠 경우에만: supabase/enable-alerts.sql)
-- 쓰는 법: Supabase 대시보드 → SQL Editor 에 붙여넣고 Run → 아래에 두 줄(pp-purge-daily, pp-remind-reports)이 나오면 성공
create extension if not exists pg_cron with schema pg_catalog;
grant usage on schema cron to postgres;
grant all privileges on all tables in schema cron to postgres;

select cron.schedule('pp-purge-daily', '23 18 * * *', 'select private.purge_all()');
select cron.schedule('pp-remind-reports', '0 0,12 * * *', 'select private.remind_open_reports()');

select jobname as "이름", schedule as "시각(UTC)", active as "켜짐" from cron.job where jobname in ('pp-purge-daily', 'pp-remind-reports') order by jobname;
