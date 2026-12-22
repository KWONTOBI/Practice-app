-- 성능 확인 (선택, PGTEST_PERF=1 bash supabase/tests/run.sh): 공개된 글 3만 개일 때 get_feed 가 1초 안에 끝나는지
-- 호스팅 Supabase 의 문장 시간 제한(8초)보다 훨씬 빨라야 함. posts_ready_order 색인(200)이 이 길을 받침
begin;
select test.admin();
select count(*) from (select test.member('w' || i) from generate_series(1, 500) i) s;
select test.member('viewer');
select test.befriend('viewer', 'w1');
insert into public.posts (author_id, client_goal_id, title, goal_type, instrument, practice_date,
                          visibility, team_id, status, audio_path, audio_ext, audio_mime, audio_bytes,
                          duration_sec, published_at)
select md5('w' || (1 + i % 500))::uuid, 'g' || i, 't' || i, '곡', '드럼', current_date,
       case when i % 4 = 0 then 'friends' else 'public' end, null,
       'ready', md5('w' || (1 + i % 500)) || '/' || gen_random_uuid() || '.m4a', 'm4a', 'audio/mp4', 1000, 30,
       now() - (i || ' seconds')::interval
from generate_series(1, 30000) i;
analyze public.posts;
create temp table timing (label text, ms numeric, n int);
grant all on timing to authenticated;
select test.login('viewer');
do $$ declare t0 timestamptz; n int; i int; begin
  for i in 1..7 loop
    t0 := clock_timestamp();
    select count(*) into n from public.get_feed('all');
    insert into timing values ('all#' || i, round(extract(epoch from clock_timestamp() - t0) * 1000), n);
  end loop;
  -- 다음 쪽 (커서)
  t0 := clock_timestamp();
  select count(*) into n from public.get_feed('all', null,
    to_char((now() - interval '100 seconds') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), null, 20);
  insert into timing values ('all cursor', round(extract(epoch from clock_timestamp() - t0) * 1000), n);
  t0 := clock_timestamp();
  select count(*) into n from public.get_feed('friends');
  insert into timing values ('friends', round(extract(epoch from clock_timestamp() - t0) * 1000), n);
  t0 := clock_timestamp();
  select count(*) into n from public.get_feed('mine');
  insert into timing values ('mine', round(extract(epoch from clock_timestamp() - t0) * 1000), n);
end $$;
select test.admin();
select label || ': ' || ms || ' ms (' || n || '줄)' as timing from timing order by label;
select test.ok((select max(ms) from timing where label like 'all%') < 1000, '글 3만 개에서 get_feed(all) 1초 안');
select test.ok((select max(ms) from timing) < 1000, '글 3만 개에서 friends·mine 도 1초 안');
rollback;
