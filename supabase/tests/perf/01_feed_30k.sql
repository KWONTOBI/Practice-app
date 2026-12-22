-- 성능 확인 (선택, PGTEST_PERF=1 bash supabase/tests/run.sh): 공개된 글 3만 개일 때 get_feed 가 1초 안에 끝나는지
-- 호스팅 Supabase 의 문장 시간 제한(8초)보다 훨씬 빨라야 함. 피드 색인 3개(200: posts_public_order·posts_author_order·posts_team_order)가 받침
-- 네 가지 자료: 빽빽함(대부분 보임) / 드묾(200개에 하나만 보임) / 하나도 안 보임 / 앞쪽 글쓴이를 거의 다 차단
begin;
select test.admin();
select count(*) from (select test.member('w' || i) from generate_series(1, 500) i) s;
select test.member('viewer');       -- 친구 w1 하나, 팀 하나
select test.member('newbie');       -- 친구도 팀도 없는 새 회원
select test.member('busy');         -- 친구 499명, 팀 20개
select test.befriend('viewer', 'w1');
select count(*) from (select test.befriend('busy', 'w' || i) from generate_series(2, 500) i) s;
select test.team('w2', array['viewer']) as t \gset v_
create temp table busy_teams as
  select tn, test.team('w' || tn, array['busy'] || array(select 'w' || j from generate_series(100, 140) j)) as id from generate_series(3, 22) tn;
analyze;
create temp table timing (kind text, label text, ms numeric, n int);
grant all on timing to authenticated;

-- 글 3만 개를 새로 넣음: v_vis(i) 는 i 번째 글(1 = 가장 최근)의 공개 범위, 글쓴이는 w(v_from)~w500 이 돌아가며
create function test.fill(v_from int, v_vis text, v_team text default 'null') returns void language plpgsql as $$
begin
  delete from public.posts;
  execute format($q$
    insert into public.posts (author_id, client_goal_id, title, goal_type, instrument, practice_date,
                              visibility, team_id, status, audio_path, audio_ext, audio_mime, audio_bytes, duration_sec, published_at)
    select md5('w' || k)::uuid, 'g' || i, 't' || i, '곡', '드럼', current_date, %s, %s,
           'ready', md5('w' || k) || '/' || gen_random_uuid() || '.m4a', 'm4a', 'audio/mp4', 1000, 30, now() - (i || ' seconds')::interval
    from generate_series(1, 30000) i cross join lateral (select %s + i %% (501 - %s) as k) z$q$, v_vis, v_team, v_from, v_from);
  analyze public.posts;
end $$;
-- 한 사람이 모든 범위를 재 봄 (첫 쪽 3번, 다음 쪽, 끝 쪽)
create function test.measure(v_kind text, v_name text, v_team uuid default null) returns void language plpgsql as $$
declare
  t0 timestamptz;
  n int;
  c record;
begin
  perform test.login(v_name);
  for c in
    select 'all 첫 쪽 ' || i as label, 'all' as scope, null::interval as ago from generate_series(1, 3) i
    union all select 'all 다음 쪽', 'all', interval '100 seconds'
    union all select 'all 끝 쪽', 'all', interval '29000 seconds'
    union all select 'friends', 'friends', null
    union all select 'friends 끝 쪽', 'friends', interval '29000 seconds'
    union all select 'team', 'team', null
    union all select 'mine', 'mine', null
  loop
    t0 := clock_timestamp();
    select count(*) into n from public.get_feed(c.scope, null,
      to_char((now() - c.ago) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), null, 20);
    insert into timing values (v_kind || ' / ' || v_name, c.label, round(extract(epoch from clock_timestamp() - t0) * 1000), n);
  end loop;
  perform test.admin();
end $$;

-- ① 빽빽함: 4개 중 3개가 모두 공개, 나머지는 친구 공개
select test.fill(1, $$case when i % 4 = 0 then 'friends' else 'public' end$$);
select test.measure('빽빽함', n) from unnest(array['viewer', 'newbie', 'busy']) n;
-- ② 드묾: 200개에 하나만 모두 공개. 나머지는 모르는 사람들의 친구 공개. 친구 w1 은 글이 없음
select test.fill(2, $$case when i % 200 = 0 then 'public' else 'friends' end$$);
select test.measure('드묾', n) from unnest(array['viewer', 'newbie', 'busy']) n;
-- ③ 하나도 안 보임: 전부 모르는 사람들의 친구 공개
select test.fill(2, $$'friends'$$);
select test.measure('안 보임', n) from unnest(array['viewer', 'newbie']) n;
-- ④ 팀 글만 3만 개: busy 의 팀 20개. 글쓴이 열에 아홉은 지금 그 팀에 없는 사람
select test.fill(2, $$'team'$$, $$(select b.id from pg_temp.busy_teams b where b.tn = 3 + i % 20)$$);
select test.measure('팀 글', n) from unnest(array['viewer', 'newbie', 'busy']) n;
--    팀이 있어도 보이는 글이 거의 없을 때: 팀원 글을 맨 뒤 조금만 남기고 모두 숨김
update public.posts set hidden_at = now() where author_id in (select user_id from public.team_members)
  and published_at > now() - interval '28000 seconds';
analyze public.posts;
select test.measure('팀 글 거의 숨김', 'busy');
-- ⑤ 차단 많음: 모두 공개 3만 개인데 viewer 가 글쓴이 499명 중 497명을 차단 (절반은 상대가 차단)
select test.fill(2, $$'public'$$);
insert into public.blocks (blocker_id, blocked_id)
select case when i % 2 = 0 then test.uid('viewer') else test.uid('w' || i) end,
       case when i % 2 = 0 then test.uid('w' || i) else test.uid('viewer') end from generate_series(4, 500) i;
analyze public.blocks;
select test.measure('차단 많음', 'viewer');

\pset tuples_only on
select '  ' || kind || ' / ' || label || ': ' || ms || ' ms (' || n || '줄)' from timing order by ctid;
\pset tuples_only off
select test.eq((select string_agg(distinct kind, ', ') from timing
                where n = 0 and label like 'all 첫 쪽%' and kind not like '안 보임%' and kind not in ('팀 글 / viewer', '팀 글 / newbie')), null, '보여야 할 피드가 비어 있지 않음');
select test.ok((select max(n) from timing where kind like '안 보임%') = 0, '안 보임 자료는 정말 하나도 안 보임');
select test.ok((select max(ms) from timing) < 1000,
               '글 3만 개에서 get_feed 는 모두 1초 안: ' || (select string_agg(kind || ' ' || label || ' ' || ms || 'ms', ', ') from timing where ms >= 1000));
rollback;
