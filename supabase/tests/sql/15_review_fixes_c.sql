-- 15 검토 고침 (다): 피드를 새로 쓴 get_feed 가 예전 방식과 똑같은 글을 주는지(마구 섞은 자료), 피드 색인,
--    안 보이는 글자·띄어 쓴 전화번호 거르기, 지워진 글에 반응·신고, 어린이가 탈퇴하면 신고에 닉네임을 안 남김
begin;
select test.admin();

-- 1) 피드 색인 (get_feed 의 갈래마다 하나). 옛 색인은 지움
select test.eq((select string_agg(indexname, ',' order by indexname) from pg_indexes
                where schemaname = 'public' and tablename = 'posts'
                  and indexname in ('posts_feed', 'posts_ready_order', 'posts_public_order', 'posts_author_order', 'posts_team_order')),
               'posts_author_order,posts_public_order,posts_team_order', '피드 색인 3개만');
select test.eq((select count(*)::int from pg_indexes
                where schemaname = 'public' and tablename = 'posts'
                  and ((indexname = 'posts_public_order' and indexdef like '%(published_at DESC, id DESC) WHERE %')
                    or (indexname = 'posts_author_order' and indexdef like '%(author_id, visibility, published_at DESC, id DESC) WHERE %')
                    or (indexname = 'posts_team_order' and indexdef like '%(team_id, published_at DESC, id DESC) WHERE %'))), 3,
               '피드 색인 모양');

-- 2) get_feed = 예전 방식. 회원 24명·팀 6개·글 300개를 마구 섞고 친구 끊기·팀 나가기·차단·신고·숨김·정지·철회·탈퇴까지 한 뒤,
--    회원 10명 × 모든 범위를 첫 쪽부터 끝까지 넘겨 보며 줄 전체를 비교. (같은 seed 면 같은 자료.
--    get_feed 를 고쳤으면 seed 를 바꾸고 walkers 를 24 로 늘려 몇 번 더 돌려 볼 것: 한 번에 15초쯤)
\set seed 20261222
\set walkers 10
-- 이름표로 정하는 0~1 사이 마구잡이 수 (줄이 나오는 순서와 상관없이 늘 같음)
create function test.rnd(key text) returns float8 language sql stable as $$
  select ('x' || substr(md5(current_setting('test.seed') || key), 1, 8))::bit(32)::bigint / 4294967296.0
$$;
select set_config('test.seed', :'seed', true), set_config('test.walkers', :'walkers', true);
create temp table who as
  select n, 'z' || n as name from generate_series(1, 24) n;
select test.member(name, case when n in (5, 11, 17) then current_date + 400 end) from who;
create temp table tm (i int primary key, id uuid);
do $$
declare
  o int;
begin
  for i in 1..6 loop
    o := 1 + floor(test.rnd('o' || i) * 24);
    insert into tm values (i, test.team('z' || o, array(select w.name from who w where w.n <> o and test.rnd('m' || i || w.name) < 0.5)));
  end loop;
end $$;
insert into public.friendships (user_a, user_b)
select least(test.uid(a.name), test.uid(b.name)), greatest(test.uid(a.name), test.uid(b.name))
from who a join who b on a.n < b.n where test.rnd('f' || a.name || b.name) < 0.3;
-- 글 300개: 시각이 90가지뿐이라 같은 시각의 글이 많음 (id 로만 순서가 갈림). 20개에 하나는 아직 올리는 중
--   보여 주는 줄의 다른 칸(개수·내 반응·닉네임·팀 이름)도 비교하려고 반응도 넣음
create temp table ps (n int primary key, id uuid, k int);
do $$
declare
  k int;
  v text;
  t uuid;
  p uuid;
begin
  for x in 1..300 loop
    k := 1 + floor(test.rnd('k' || x) * 24);
    v := (array['public', 'friends', 'team'])[1 + floor(test.rnd('v' || x) * 3)];
    t := null;
    if v = 'team' then
      select tm.id into t from tm join public.team_members m on m.team_id = tm.id and m.user_id = test.uid('z' || k)
      order by test.rnd('t' || x || '-' || tm.i) limit 1;
      if t is null then v := 'friends'; end if;
    end if;
    p := test.ready_post('z' || k, v, t);
    insert into ps values (x, p, k);
    update public.posts y set title = '글' || x, published_at = now() - floor(test.rnd('at' || x) * 90) * interval '1 minute',
           hidden_at = case when test.rnd('h' || x) < 0.06 then now() end where y.id = p;
    if x % 20 = 0 then
      update public.posts y set status = 'uploading', published_at = null, audio_mime = null, audio_bytes = null where y.id = p;
    end if;
  end loop;
end $$;
alter table public.reactions disable trigger user;
insert into public.reactions (post_id, user_id, post_author_id, kind)
select ps.id, test.uid(w.name), test.uid('z' || ps.k), case when test.rnd('rk' || ps.n || w.name) < 0.7 then 'like' else 'dislike' end
from ps join who w on w.n <> ps.k where ps.n % 20 <> 0 and test.rnd('r' || ps.n || '-' || w.name) < 0.05;
alter table public.reactions enable trigger user;
-- 관계 바꾸기: 친구 끊기·팀 나가기(글은 남음)·차단(친구인 채로 남은 것도)·신고·정지(끝난 정지도)·동의 철회·동의 없음·탈퇴·팀 삭제
delete from public.friendships f using who a, who b
where f.user_a = test.uid(a.name) and f.user_b = test.uid(b.name) and test.rnd('uf' || a.name || b.name) < 0.25;
delete from public.team_members m using public.teams t, tm, who w
where t.id = m.team_id and t.owner_id <> m.user_id and tm.id = m.team_id and m.user_id = test.uid(w.name)
  and test.rnd('ut' || tm.i || w.name) < 0.25;
insert into public.blocks (blocker_id, blocked_id)
select test.uid(a.name), test.uid(b.name) from who a join who b on a.n <> b.n where test.rnd('b' || a.name || b.name) < 0.05;
insert into public.reports (kind, reporter_id, post_id, post_title, target_user_id, reason)
select 'post', test.uid(w.name), ps.id, '글' || ps.n, test.uid('z' || ps.k), 'spam'
from ps join who w on w.n <> ps.k where test.rnd('p' || ps.n || '-' || w.name) < 0.02;
update private.member_status s set suspended_until = now() + interval '1 day' where s.user_id = test.uid('z2');
update private.member_status s set suspended_until = now() - interval '1 day' where s.user_id = test.uid('z3');
update private.guardian_consents g set withdrawn_at = now() where g.child_id = test.uid('z5');
delete from private.guardian_consents g where g.child_id = test.uid('z11');
delete from auth.users u where u.id = test.uid('z9');
delete from public.teams t where t.id = (select id from tm where i = 6);
analyze public.posts;

-- 예전 get_feed 그대로 (1.1 첫 판). private.can_view_post_as(p, me) 만 미리 적어 둔 표(seen)에서 찾게 바꿈 (글마다 다시 부르면 느려서)
create table test.seen as
  select test.uid(w.name) as viewer, p.id as post_id
  from who w cross join public.posts p
  where w.n <= :walkers and private.can_view_post_as(p, test.uid(w.name));
create unique index on test.seen (viewer, post_id);
analyze test.seen;
create function test.old_feed(p_scope text, p_team_id uuid default null,
  p_before_published text default null, p_before_id uuid default null, p_limit int default 20)
returns table (id uuid, author_id uuid, nickname text, author_instrument text, title text, goal_type text,
  details jsonb, instrument text, practice_date date, visibility text, team_id uuid, team_name text,
  audio_path text, audio_ext text, duration_sec int, like_count int, dislike_count int, my_reaction text,
  is_mine boolean, hidden boolean, published_at text)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_reader();
  lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
  cur timestamptz;
begin
  if p_scope is null or p_scope not in ('all', 'friends', 'team', 'mine') then
    raise exception 'invalid_input';
  end if;
  if p_before_published is not null then
    begin
      cur := p_before_published::timestamptz;
    exception when others then
      raise exception 'invalid_input';
    end;
  end if;

  return query
  select p.id, p.author_id, pr.nickname, pr.instrument, p.title, p.goal_type, p.details, p.instrument,
         p.practice_date, p.visibility, p.team_id, t.name, p.audio_path, p.audio_ext, p.duration_sec,
         (select count(*)::int from public.reactions r where r.post_id = p.id and r.kind = 'like'),
         case when p.author_id = me
              then (select count(*)::int from public.reactions r where r.post_id = p.id and r.kind = 'dislike')
         end,
         (select r.kind from public.reactions r where r.post_id = p.id and r.user_id = me),
         p.author_id = me,
         p.hidden_at is not null,
         to_char(p.published_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  from public.posts p
  left join public.profiles pr on pr.id = p.author_id
  left join public.teams t on t.id = p.team_id
  where p.status = 'ready'
    and (cur is null
         or (p_before_id is null and p.published_at < cur)
         or (p_before_id is not null and (p.published_at, p.id) < (cur, p_before_id)))
    and case p_scope
          when 'mine' then p.author_id = me
          when 'all' then exists (select 1 from test.seen s where s.viewer = me and s.post_id = p.id)
          when 'friends' then p.author_id <> me and private.are_friends(me, p.author_id)
                              and exists (select 1 from test.seen s where s.viewer = me and s.post_id = p.id)
          when 'team' then p.visibility = 'team' and p.team_id is not null
                           and (p.team_id = p_team_id or (p_team_id is null and private.in_team(me, p.team_id)))
                           and exists (select 1 from test.seen s where s.viewer = me and s.post_id = p.id)
          else false
        end
  order by p.published_at desc, p.id desc
  limit lim;
end;
$$;
-- 두 함수를 같은 조건으로 불러 줄 전체를 비교. 에러면 에러 이름을 비교. 돌려주는 값 = 새 함수의 줄들
create function test.same_feed(p_name text, p_scope text, p_team uuid, p_at text, p_id uuid, p_limit int) returns jsonb
language plpgsql as $$
declare
  got jsonb;
  want jsonb;
begin
  begin
    select coalesce(jsonb_agg(to_jsonb(f)), '[]') into want from test.old_feed(p_scope, p_team, p_at, p_id, p_limit) f;
  exception when others then
    want := to_jsonb(sqlerrm);
  end;
  begin
    select coalesce(jsonb_agg(to_jsonb(f)), '[]') into got from public.get_feed(p_scope, p_team, p_at, p_id, p_limit) f;
  exception when others then
    got := to_jsonb(sqlerrm);
  end;
  if got is distinct from want then
    raise exception 'FAIL: 예전 피드와 다름: % % team=% (% %) limit=% → got %, want %', p_name, p_scope, p_team, p_at, p_id, p_limit,
      (select array_agg(x ->> 'title') from jsonb_array_elements(got) x),
      (select array_agg(x ->> 'title') from jsonb_array_elements(want) x);
  end if;
  return got;
end $$;
grant select on who, tm to authenticated;
grant execute on function test.rnd(text) to authenticated;
create temp table walked (name text, scope text, pages int, n int);
grant insert, select on walked to authenticated;
do $$
declare
  w record;
  s record;
  res jsonb;
  at text;
  aid uuid;
  ids text[];
  pages int;
  lim int;
  tag text;
begin
  for w in select * from who where n <= current_setting('test.walkers')::int order by n loop
    perform test.login(w.name);
    for s in
      select v.scope, null::uuid as team from unnest(array['all', 'friends', 'team', 'mine']) v(scope)
      union all select 'team', t.id from tm t where t.i in (w.n % 5 + 1, (w.n + 2) % 5 + 1, 6)   -- 내가 없는 팀·나간 팀·지워진 팀(6)도
      union all select 'all', (select id from tm where i = 1)    -- 다른 범위에서는 팀 값을 무시
      union all select 'nope', null union all select null, null
    loop
      at := null; aid := null; ids := '{}'; pages := 0;
      loop                                                       -- 첫 쪽부터 끝까지
        tag := format('%s %s %s %s', w.n, s.scope, (select i from tm where id = s.team), pages);
        lim := case when pages > 3 then 50 else (array[1, 7, 20, 50])[1 + floor(test.rnd('lim' || tag) * 4)] end;
        res := test.same_feed(w.name, s.scope, s.team, at, aid, lim);
        exit when jsonb_typeof(res) <> 'array' or jsonb_array_length(res) = 0;
        pages := pages + 1;
        ids := ids || array(select x ->> 'id' from jsonb_array_elements(res) x);
        at := res -> -1 ->> 'published_at';
        aid := (res -> -1 ->> 'id')::uuid;
      end loop;
      if (select count(distinct x) from unnest(ids) x) <> cardinality(ids) then
        raise exception 'FAIL: 같은 글이 두 번: % %', w.name, s.scope;
      end if;
      if s.team is null then insert into walked values (w.name, s.scope, pages, cardinality(ids)); end if;
      continue when s.team is not null and test.rnd('skip' || tag) < 0.7;
      -- 커서의 다른 모양: id 없이 시각만, 글과 상관없는 시각·id, 이상한 글자, 개수의 끝 값
      at := to_char((now() - floor(test.rnd('at' || tag) * 90) * interval '1 minute') at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"');
      perform test.same_feed(w.name, s.scope, s.team, at, null, 50);
      perform test.same_feed(w.name, s.scope, s.team, at, gen_random_uuid(), 13);
      perform test.same_feed(w.name, s.scope, s.team, null, gen_random_uuid(), null);
      perform test.same_feed(w.name, s.scope, s.team, at, null, -3);
    end loop;
    perform test.same_feed(w.name, 'all', null, 'x', null, 20);
    perform test.same_feed(w.name, 'all', null, 'infinity', null, 999);
    perform test.same_feed(w.name, 'mine', null, '-infinity', null, 20);
  end loop;
  perform test.admin();
end $$;
-- 자료가 충분히 섞였는지 (비어서 저절로 맞은 게 아닌지)
select test.eq((select string_agg(scope, ',' order by scope)
                from (select scope from walked where n > 5 group by scope having count(*) >= 5) z), 'all,friends,mine,team',
               '범위마다 글이 6개 넘게 보이는 사람이 5명 이상');
select test.ok((select max(pages) from walked where scope = 'all') > 3, '여러 쪽을 넘겨 봄');
select test.eq((select count(*)::int from walked where name in ('z2', 'z5', 'z9') and n > 0), 0, '정지·철회·탈퇴한 사람은 못 봄');

--    안 보이는 글이 앞에 많아도 다음 묶음으로 이어 감: 팀을 나간 사람의 글 60개(갈래에서 빠짐) +
--    보호자 동의가 없는 어린이의 글 60개(마지막 결정에서 빠짐) → 그 뒤의 글이 나옴
select test.member('y1');
select test.member('y2');
select test.member('y3');
select test.member('y4', current_date + 400);
select test.team('y1', array['y2', 'y3', 'y4']) as t \gset y_
select count(*) from (select test.ready_post(n, 'team', :'y_t') from unnest(array['y2', 'y4']) n, generate_series(1, 60)) z;
select test.ready_post('y3', 'team', :'y_t') as p \gset y_
update public.posts set published_at = now() - interval '1 hour' where id = :'y_p';
delete from public.team_members where team_id = :'y_t' and user_id = test.uid('y2');
delete from private.guardian_consents where child_id = test.uid('y4');
select test.login('y1');
select test.eq((select string_agg(id::text, ',') from public.get_feed('team', :'y_t', null, null, 5)), :'y_p', '앞의 120개가 안 보여도 뒤의 글이 나옴');
select test.eq((select string_agg(id::text, ',') from public.get_feed('friends')), null, '친구가 없으면 빈 피드');
select test.admin();

-- 3) 글자 거르기 (FILT-2)
create function test.text_check(t text, strict boolean) returns text language plpgsql as $$
begin
  perform private.check_text(t, strict);
  return 'ok';
exception when others then
  return sqlerrm;
end $$;
--    안 보이는 글자가 섞이면 어느 칸이든 거절
select test.eq(test.text_check('가' || chr(c) || '나', false), 'text_not_allowed', 'U+' || to_hex(c))
from unnest(array[x'3164'::int, x'115F'::int, x'1160'::int, x'FFA0'::int, x'2800'::int, x'00AD'::int, x'061C'::int, x'180E'::int,
                  x'034F'::int, x'200B'::int, x'200D'::int, x'202E'::int, x'2066'::int, x'206F'::int, x'FEFF'::int, x'FFF9'::int,
                  x'E0001'::int, x'E0041'::int, x'E007F'::int, x'E0080'::int,
                  x'FFFC'::int, x'1BCA0'::int, x'1BCA3'::int, x'1D159'::int, x'1D173'::int, x'13441'::int]) c;
--    모양 고르기 글자(U+FE0F 등)만 있거나, 맨 앞·빈칸 뒤에 있거나, 이어서 여러 개면 거절
select test.eq(test.text_check(t, false), 'text_not_allowed', '홀로 쓴 모양 고르기 글자')
from unnest(array[E'\uFE0F', E'\uFE0F\uFE0F', E'가 \uFE0F', E'가\uFE0F\uFE01', E'\U000E0100', E'가\U000E0101\U000E0102']) t;
--    보이는 글자가 없음 (줄 안 바꾸는 빈칸·전각 빈칸·얇은 빈칸·결합 부호만)
select test.eq(test.text_check(t, false), 'invalid_input', '보이는 글자 없음')
from unnest(array[E'\u00A0', E'\u3000\u3000', E'\u2003 \u2009', E'\u0301', E'\u2028', E' \u1680 ']) t;
--    전화번호: 여러 칸·빗금·밑줄·나라 번호·다른 나라 숫자·덧붙인 모양. 링크: 고리점
select test.eq(test.text_check(t, true), 'text_not_allowed', '거절: ' || t)
from unnest(array['01012345678', '010-1234-5678', '010 1234  5678', '010/1234/5678', '010 - 1234 - 5678', '010_1234_5678',
                  '+82 10 1234 5678', '+82 (0)10-1234-5678', '82-10-1234-5678', '0082 10 1234 5678', '(010) 1234-5678',
                  '010ㅡ1234ㅡ5678', '010ー1234ー5678', '010🎵1234🎵5678', '연락 010.123.4567 주세요', '０１０ １２３４　５６７８',
                  '٠١٠١٢٣٤٥٦٧٨', '۰۱۰ ۱۲۳۴ ۵۶۷۸', '०१०-१२३४-५६७८', '๐๑๐ ๑๒๓๔ ๕๖๗๘',
                  '0️⃣1️⃣0️⃣1️⃣2️⃣3️⃣4️⃣5️⃣6️⃣7️⃣8️⃣',
                  'open。kakao。com', 'band。kr', 'me@naver。com', 'https://a.b',
                  -- 주소 바로 뒤에 조사·다른 나라 글자·밑줄이 붙은 것
                  'naver.com에서 봐요', 'open.kakao.com으로 오세요', 'bit.ly는 여기', 'abc.comで見て', '看youtube.com吧', 'vk.comтам', 'line.meดู',
                  'abc.com_x', 'NAVER.COM에', '(a.kr)',
                  -- 두 자리씩 띄운 번호, 나라 번호 뒤를 띄운 것, 앞이 다른 글자, 동그라미 숫자, 옛 번호
                  '010-12-34-56-78', '010 12 34 56 78 로', '+82 1 0 1234 5678', '+82-16-123-4567', '0082 11 123 4567', '번호는01012345678',
                  '⓿❶⓿ ❶❷❸❹ ❺❻❼❽', '010 ➊➋➌➍ ➎➏➐➑', '⓪①⓪ ①②③④ ⑤⑥⑦⑧', '016 123 4567']) t;
--    평범한 연습 글과 14개 언어·그림글자는 통과
select test.eq(test.text_check(t, true), 'ok', '통과: ' || t)
from unnest(array['BPM 120-140-160', '2026-12-22', 'Op. 10 No. 12', 'BWV 1007-1012', '1-2-3-4 010', 'BWV 1010 1011 1012',
                  '2019-2018-2017', 'BPM 82 → 120', '0-1-0-1-2-3-2-1', 'x 0 2 2 1 0', '010번 곡', '01:10 ~ 02:30', 'p.10-19',
                  '60 80 100 120', 'Am7 | D7 | Gmaj7', '32분음표 120bpm (1-16마디)', 'ㅋㅋㅋ', '♪', '🎸', '❤️ 연습', '♥️♥️', '🇰🇷 아리랑',
                  '👍🏽', '1️⃣ 스케일',
                  -- 주소·전화번호처럼 생겼지만 아닌 것
                  'No.1.commence', 'Kap.3.Melodie', 'v1.common', 'Nr.4.Orgel', 'Mt.Melodía', 'u.meß', 'x.comic 연습',
                  'ISBN 9780193727274', '9790193012345', '978-0-19-372727-4', '82 16 120 2026', 'BPM 82 16 100-1200', '82-10-100-1000',
                  '0-1-0-2-0-3-0-4-0-5-0', '01.06.2026 120', '010 2026-12-22', '010-020-030-040-050', 'No.010 12 24 36', '010 100 110 120', '२०२६-१२-२२', '٣ تمارين',
                  '오늘의 연습', 'Today''s practice', '今日の練習。もう一度', '今天的练习。再来一次', 'Práctica de hoy: ¡olé!', 'Упражнение №1',
                  'Prática de violão', 'आज का अभ्यास क्षत्रिय', 'Übung für heute', 'Étude à répéter', 'Oefening van vandaag',
                  'Esercizio di oggi: è così', 'Latihan hari ini', 'ฝึกซ้อมกีตาร์วันนี้ น้ำใจ']) t;
--    엄격하지 않은 칸은 전화번호·링크를 안 봄. 빈 글자·진짜 빈칸·null 은 부르는 쪽이 검사
select test.eq(test.text_check(t, false), 'ok', '느슨한 검사') from unnest(array['010 1234 5678', 'band.com', '', '   ', null]) t;
--    앱이 부르는 함수에서도: 제목·팀 이름은 보이는 글자가 있어야 함
select test.member('x1');
select test.login('x1');
--    상세 칸(곡·책 이름 등)도 제목처럼: 줄바꿈·탭·빈칸만은 안 됨, 링크도 안 됨
select test.throws(format('select * from public.create_post(''gd'', ''연습'', ''곡'', %L::jsonb, ''드럼'', current_date, ''public'', null, ''m4a'', 10)',
                          jsonb_build_object('song', t)), e, '상세 값: ' || e)
from (values (E'첫 줄\n둘째 줄', 'invalid_input'), (E'a\tb', 'invalid_input'), (E'a\rb', 'invalid_input'), ('   ', 'invalid_input'),
             (E'\u00A0', 'invalid_input'), ('youtu.be 말고 naver.com에서', 'text_not_allowed')) v(t, e);
select test.no_error($$select * from public.create_post('gd', '연습', '곡', '{"song": " 봄날 (Spring Day) "}', '드럼', current_date, 'public', null, 'm4a', 10)$$, '평범한 상세 값');
select test.throws(format('select * from public.create_post(%L, %L, ''곡'', ''{}'', ''드럼'', current_date, ''public'', null, ''m4a'', 10)',
                          'gx', t), e, '글 제목: ' || e)
from (values (E'\u3164\u3164', 'text_not_allowed'), (E'\u2800', 'text_not_allowed'), (E'\u00A0', 'invalid_input'),
             ('010 - 1234 - 5678', 'text_not_allowed')) v(t, e);
select test.throws(format('select public.create_team(%L)', t), e, '팀 이름: ' || e)
from (values (E'\u3164\u3164', 'text_not_allowed'), (E'\u00A0\u3000', 'invalid_input'), ('010 1234  5678', 'text_not_allowed')) v(t, e);
select test.no_error($$select * from public.create_post('gx', '🎸 BPM 120-140-160 ❤️', '곡', '{}', '드럼', current_date, 'public', null, 'm4a', 10)$$, '평범한 제목');
select test.no_error($$select public.create_team('재즈 밴드 🎷')$$, '평범한 팀 이름');
--    닉네임: 82 로 시작하는 휴대폰 번호도
select test.throws($$update public.profiles set nickname = '821012345678' where id = auth.uid()$$, 'text_not_allowed', '나라 번호 닉네임');
select test.no_error($$update public.profiles set nickname = 'Kim_010' where id = auth.uid()$$, '평범한 숫자 닉네임');
select test.admin();

-- 4) 지워진 글에 좋아요·신고 → 늘 not_found (동시에 지워지는 경우는 concurrency.sh 의 n2·o·p)
select test.ready_post('y1') as p \gset gone_
delete from public.posts where id = :'gone_p';
select test.login('x1');
select test.throws(format('select public.set_reaction(%L, ''like'')', :'gone_p'), 'not_found', '지워진 글 좋아요');
select test.throws(format('select public.report_post(%L, ''spam'')', :'gone_p'), 'not_found', '지워진 글 신고');
select test.admin();

-- 5) 신고당한 사람이 탈퇴할 때 닉네임: 만 14세 미만·동의 철회는 지우고(null) 어른은 남김 (D6)
select test.member('d6_adult');
select test.member('d6_grown', current_date - 1);           -- 이제 만 14세가 지남 (동의도 살아 있음) → 어른과 같음
select test.member('d6_kid', current_date + 300);
select test.member('d6_wdrawn', current_date + 300);
select test.member('d6_oldwd', current_date - 1);           -- 만 14세가 지났지만 보호자 동의가 철회됨
select test.member(n) from unnest(array['d6_r1', 'd6_r2']) n;
create temp table d6 as
  select n, test.ready_post(n) as p from unnest(array['d6_adult', 'd6_grown', 'd6_kid', 'd6_wdrawn', 'd6_oldwd']) n;
grant select on d6 to authenticated;
select test.login('d6_r1');
select public.report_post(p, 'spam') from d6 where n not like '%wd%';
select public.report_user(test.uid(n), 'abuse') from d6;
select test.login('d6_r2');
select public.report_user(test.uid(n), 'hate') from d6;
select test.admin();
update private.guardian_consents set withdrawn_at = now() where child_id in (test.uid('d6_wdrawn'), test.uid('d6_oldwd'));
select test.eq((select count(*)::int from public.reports where target_nickname in (select n from d6)), 13, '탈퇴 전에는 모두 닉네임이 있음');
create temp table d6_ids as select r.id, d.n from public.reports r join d6 d on r.target_user_id = test.uid(d.n);
delete from auth.users where id in (select test.uid(n) from d6);
select test.eq((select string_agg(x.n || ':' || x.kept || '/' || x.total, ' ' order by x.n)
                from (select i.n, count(r.target_nickname) as kept, count(*) as total
                      from d6_ids i join public.reports r on r.id = i.id
                      where r.target_user_id is null and r.target_deleted_at is not null group by i.n) x),
               'd6_adult:3/3 d6_grown:3/3 d6_kid:0/3 d6_oldwd:0/2 d6_wdrawn:0/2', '어린이·철회는 닉네임을 안 남기고 신고 줄은 남음');
select test.ok(not exists (select 1 from public.reports r where to_jsonb(r)::text ~ 'd6_(kid|wdrawn|oldwd)'), '다른 칸에도 어린이 닉네임 없음');
--    운영자 목록은 닉네임이 없어도 한 건씩 보임
select test.eq((select count(*)::int from private.mod_open_reports m
                where m.target_user_id is null and m.target_deleted_at is not null and m.author_nickname is null and m.reporters = 1), 7,
               '운영자 목록에 닉네임 없는 신고 7건');
select test.eq((select count(*)::int from private.mod_open_reports m where m.author_nickname in ('d6_adult', 'd6_grown')), 6, '어른 신고 6건');

-- 6) 아이가 보호자 이메일로 로그인한 채 가입 → 이유를 바로 알려 줌 (guardian_same_email). 토큰은 남아서 내 이메일로 다시 하면 됨
select test.user('sg');
update auth.users set raw_user_meta_data = '{"guardian_only": true}' where id = test.uid('sg');
select test.login('sg');
select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1') as tok \gset sg_
select test.throws(format('select public.register_member(''1.1'', %L)', :'sg_tok'), 'guardian_same_email', '보호자 계정으로 가입');
select test.admin();
select test.user('skid');
select test.login('skid');
select test.no_error(format('select public.register_member(''1.1'', %L)', :'sg_tok'), '그 토큰으로 내 이메일 계정은 가입됨');
select test.admin();
select test.ok(not exists (select 1 from auth.users where id = test.uid('sg')), '보호자 임시 계정은 지워짐');

-- 7) 만 14세가 지났어도 보호자 동의가 철회됐으면 닉네임·악기를 못 바꿈 (profiles_guard 의 두 번째 조건)
select test.member('oldwd', current_date - 1);
update private.guardian_consents set withdrawn_at = now() where child_id = test.uid('oldwd');
select test.login('oldwd');
select test.throws($$update public.profiles set nickname = 'newname' where id = auth.uid()$$, 'consent_withdrawn', '철회 + 만 14세 지남: 닉네임');
select test.throws($$update public.profiles set instrument = '피아노' where id = auth.uid()$$, 'consent_withdrawn', '철회 + 만 14세 지남: 악기');
select test.admin();
rollback;
