-- 신고 알림 켜기 (SQL 5개를 먼저 실행한 뒤에. 여러 번 실행해도 안전해요. 실행할 때마다 시험 알림이 1번 와요)
-- 하는 일: 인터넷으로 보내는 기능(pg_net)을 켜고, Discord 로 시험 알림을 보냄
-- 준비: Discord 채널의 웹훅 주소를 Supabase 의 Vault 에 이름 report_webhook_url 로 넣기 (store/CHECKLIST.md 8-2 의 4번)
--   ⚠️ 웹훅 주소는 비밀번호와 같아요. 이 파일이나 SQL Editor 에 적지 말고 Vault 화면에만
-- 쓰는 법: Supabase 대시보드 → SQL Editor 에 붙여넣고 Run → 표에 ❌ 가 없고, Discord 에 "시험 알림"이 오면 성공
create extension if not exists pg_net with schema extensions;
commit;   -- 켜는 일을 먼저 끝냄. 같이 끝내면 처음 한 번은 시험 알림이 서버 안에 남아 안 나갈 수 있음 (보내는 일꾼이 새 표가 잠긴 동안 깨어났다가 그냥 잠듦)

-- 주소가 맞는지만 보고, 주소 자체는 보여 주지 않음 (화면을 캡처해도 괜찮아요)
with
secret as (select max(btrim(decrypted_secret, E' \t\r\n')) as url from vault.decrypted_secrets where name = 'report_webhook_url'),
sent as materialized (
  select private.send_operator_alert('🔔 **시험 알림** · Practice and peace 신고 알림이 켜졌어요. 앞으로 신고가 오면 여기로 알려 드려요') as id
)
select case when ok then '✅' else '❌' end as "결과", item as "항목", todo as "할 일"
from (
  select 1 as no, url is not null as ok, 'Vault 에 웹훅 주소가 있음' as item,
         case when url is null then 'Vault 에서 이름을 report_webhook_url 로 해서 주소 넣기' else '' end as todo from secret
  union all
  select 2, coalesce(url ~ '^https://([a-z]+\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$', false), 'Discord 웹훅 주소 모양이 맞음',
         case when coalesce(url ~ '^https://([a-z]+\.)?discord(app)?\.com/api/webhooks/[0-9]+/[A-Za-z0-9_-]+$', false) then ''
              else 'Discord 에서 "웹후크 URL 복사"를 다시 눌러 Vault 의 값을 바꾸기' end from secret
  union all
  select 3, id is not null, '시험 알림을 보냄',
         case when id is null then '위 두 줄을 먼저 고치고 다시 실행' else '10초쯤 뒤 Discord 를 확인' end from sent
) x
order by no;
