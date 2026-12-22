-- 05 누가 무엇을 보나: 피드(get_feed)와 녹음 서명(storage) 이 같은 규칙(can_view_post_as)을 따르는지
begin;
select test.admin();

-- 등장인물
select test.member(n) from unnest(array['va', 'vf', 'vs', 'vt', 'vbd', 'vbr', 'vrep', 'vl', 'vlt', 'vp', 'vpf']) n;
select test.user('vu');                                      -- 미가입자
select test.team('va', array['vt', 'vbd', 'vbr', 'vrep']) as t \gset ta_
select name as ta_name from public.teams where id = :'ta_t' \gset
select test.team('vlt', array['vl']) as t \gset tl_
select test.team('vp', array['vpf']) as t \gset tp_
select test.befriend('va', x) from unnest(array['vf', 'vbd', 'vbr', 'vrep']) x;
select test.befriend('vp', 'vpf');
select test.befriend('vl', 'vs');

-- va 의 글 3개 (public, friends, team)
select test.post('va', 'public') as p \gset a_pub_
select test.post('va', 'friends') as p \gset a_fr_
select test.post('va', 'team', :'ta_t') as p \gset a_tm_
-- vl 의 팀 글 → vl 이 팀을 나감 (글은 남지만 팀원도 못 봄)
select test.post('vl', 'public') as p \gset l_pub_
select test.post('vl', 'friends') as p \gset l_fr_
select test.post('vl', 'team', :'tl_t') as p \gset l_tm_
select test.login('vl');
select public.leave_team(:'tl_t');
-- vp 의 글 → vp 정지
select test.post('vp', 'public') as p \gset p_pub_
select test.post('vp', 'friends') as p \gset p_fr_
select test.post('vp', 'team', :'tp_t') as p \gset p_tm_
select test.admin();
update private.member_status set suspended_until = now() + interval '3 days' where user_id = test.uid('vp');
-- va 가 vbd 를 차단, vbr 이 va 를 차단 (둘 다 친구·팀원이었음)
select test.login('va');
select public.block_user(test.uid('vbd'));
select test.login('vbr');
select public.block_user(test.uid('va'));
-- vrep 이 va 의 글 3개를 모두 신고
select test.login('vrep');
select public.report_post(p, 'spam') from unnest(array[:'a_pub_p', :'a_fr_p', :'a_tm_p']::uuid[]) p;

-- 기대표: (보는 사람, 글, 기대) — 'anon' 은 로그인 안 한 사람
create temp table vis_case (viewer text, post uuid, want boolean, label text) on commit drop;
insert into vis_case
select v.viewer, x.post, substr(v.want, x.i::int, 1) = 'T', v.viewer || ' → ' || x.kind
from (values ('va', 'TTT'), ('vf', 'TTF'), ('vs', 'TFF'), ('vt', 'TFT'), ('vbd', 'FFF'), ('vbr', 'FFF'),
             ('vrep', 'FFF'), ('vu', 'FFF'), ('anon', 'FFF')) v(viewer, want)
cross join unnest(array[:'a_pub_p', :'a_fr_p', :'a_tm_p']::uuid[], array['va-public', 'va-friends', 'va-team'])
           with ordinality x(post, kind, i);
-- 팀 나간 글쓴이 vl: 팀원 vlt 는 public 만, 친구 vs 는 public·friends, vl 자신은 전부
insert into vis_case
select v.viewer, x.post, substr(v.want, x.i::int, 1) = 'T', v.viewer || ' → ' || x.kind
from (values ('vl', 'TTT'), ('vlt', 'TFF'), ('vs', 'TTF'), ('vu', 'FFF')) v(viewer, want)
cross join unnest(array[:'l_pub_p', :'l_fr_p', :'l_tm_p']::uuid[], array['vl-public', 'vl-friends', 'vl-team(나감)'])
           with ordinality x(post, kind, i);
-- 정지된 글쓴이 vp: 친구이자 팀원 vpf 도 못 봄, 남은 아무도 못 봄, vp 자신은 볼 수 있음(정지라 피드는 못 부름 → 서명만)
insert into vis_case
select v.viewer, x.post, substr(v.want, x.i::int, 1) = 'T', v.viewer || ' → ' || x.kind
from (values ('vpf', 'FFF'), ('vs', 'FFF'), ('anon', 'FFF')) v(viewer, want)
cross join unnest(array[:'p_pub_p', :'p_fr_p', :'p_tm_p']::uuid[], array['vp-public', 'vp-friends', 'vp-team'])
           with ordinality x(post, kind, i);

-- 각 칸: get_feed('all') 에 있나, 서명할 수 있나, 관리자가 계산한 can_view_post_as 가 모두 기대와 같아야 함
do $$
declare
  c vis_case;
  cases vis_case[];
  path text;
  in_feed boolean;
  signable boolean;
  rule boolean;
begin
  select array_agg(v order by v.label) into cases from vis_case v;
  foreach c in array cases loop
    perform test.admin();
    select p.audio_path, private.can_view_post_as(p, case when c.viewer = 'anon' then null else test.uid(c.viewer) end)
      into path, rule
    from public.posts p where p.id = c.post;
    if c.viewer = 'anon' then
      perform test.anon();
    else
      perform test.login(c.viewer);
    end if;
    in_feed := test.feed_has(c.post);
    -- 동적 SQL 로 부름: 같은 블록 안에서 SQL 함수 계획이 첫 역할의 RLS 로 굳는 것을 피함
    execute 'select storage_mock.can_sign($1, $2)' into signable using 'recordings', path;
    perform test.admin();
    if rule is distinct from c.want then
      raise exception 'FAIL: can_view_post_as % (got %, want %)', c.label, rule, c.want;
    end if;
    if in_feed is distinct from c.want then
      raise exception 'FAIL: get_feed %  (got %, want %)', c.label, in_feed, c.want;
    end if;
    if signable is distinct from c.want then
      raise exception 'FAIL: can_sign % (got %, want %)', c.label, signable, c.want;
    end if;
  end loop;
end
$$;
select test.eq((select count(*)::int from vis_case), 48, '기대표 칸 수');

-- 정지된 글쓴이 자신: 피드는 suspended 에러지만, 내 파일은 서명 가능, 규칙상 내 글은 보임
select test.admin();
select test.ok(private.can_view_post_as(p, test.uid('vp')), '정지된 글쓴이도 규칙상 자기 글') from public.posts p where p.id = :'p_pub_p';
select test.login('vp');
select test.throws($$select public.get_feed('all')$$, 'suspended', '정지된 글쓴이 피드');
select test.ok(storage_mock.can_sign('recordings', test.uid('vp')::text || '/' || :'p_pub_p' || '.m4a'), '정지된 글쓴이 내 파일 서명');

-- 미가입자·anon 의 피드는 에러
select test.login('vu');
select test.throws($$select public.get_feed('all')$$, 'not_registered', '미가입자 피드');
select test.anon();
select test.throws($$select public.get_feed('all')$$, '42501', 'anon 피드');

-- 범위별 피드: friends 는 친구 글만(내 글 제외), team 은 그 팀 글만
select test.login('vf');
select test.eq((select string_agg(f.id::text, ',' order by f.id) from public.get_feed('friends') f),
               (select string_agg(x::text, ',' order by x) from unnest(array[:'a_pub_p', :'a_fr_p']::uuid[]) x),
               'vf 의 friends 피드 = va 의 public·friends');
select test.login('vt');
select test.eq((select string_agg(f.id::text, ',') from public.get_feed('team', :'ta_t') f), :'a_tm_p'::text, 'vt 의 team 피드');
select test.eq((select string_agg(f.id::text, ',') from public.get_feed('team') f), :'a_tm_p'::text, 'vt 의 team 피드(팀 지정 없음)');
select test.eq((select string_agg(f.team_name, ',') from public.get_feed('team') f), :'ta_name'::text, 'team_name');
select test.eq((select count(*)::int from public.get_feed('team', :'tl_t')), 0, '내 팀 아닌 팀 지정');
select test.eq((select count(*)::int from public.get_feed('friends')), 0, '친구 없음');
select test.throws($$select public.get_feed('everyone')$$, 'invalid_input', '틀린 범위');
select test.throws($$select public.get_feed(null)$$, 'invalid_input', '범위 null');
select test.throws($$select public.get_feed('all', null, 'not a time')$$, 'invalid_input', '틀린 커서');

-- 피드 줄 모양: 남의 글 dislike_count 는 null, 내 글은 숫자, 닉네임·is_mine
select test.login('vf');
select test.eq((select f.dislike_count from public.get_feed('all') f where f.id = :'a_pub_p'), null::int, '남의 줄 dislike_count null');
select test.eq((select f.nickname || '|' || f.is_mine || '|' || f.hidden || '|' || f.like_count || '|' || coalesce(f.my_reaction, '-')
                from public.get_feed('all') f where f.id = :'a_pub_p'), 'va|false|false|0|-', '남의 줄 모양');
select public.set_reaction(:'a_pub_p', 'like');
select test.eq((select f.like_count || '|' || f.my_reaction from public.get_feed('all') f where f.id = :'a_pub_p'),
               '1|like', '좋아요 뒤 줄');
select test.login('va');
select test.eq((select f.dislike_count from public.get_feed('mine') f where f.id = :'a_pub_p'), 0, '내 줄 dislike_count 숫자');
select test.eq((select bool_and(f.is_mine) from public.get_feed('mine') f), true, 'mine 은 내 글');

-- 친구를 끊으면 friends 글이 안 보임
select public.remove_friend(test.uid('vf'));
select test.login('vf');
select test.ok(not test.feed_has(:'a_fr_p'), '친구 끊은 뒤 friends 글');
select test.ok(not storage_mock.can_sign('recordings', test.uid('va')::text || '/' || :'a_fr_p' || '.m4a'), '친구 끊은 뒤 서명');
select test.ok(test.feed_has(:'a_pub_p'), 'public 글은 그대로');

-- 팀을 지우면 팀 글은 글쓴이만
select test.login('va');
select public.delete_team(:'ta_t');
select test.admin();
select test.eq((select visibility || '|' || coalesce(team_id::text, 'null') from public.posts where id = :'a_tm_p'), 'team|null', '팀 삭제 뒤 글');
select test.login('vt');
select test.ok(not test.feed_has(:'a_tm_p'), '팀 삭제 뒤 팀원');
select test.ok(not storage_mock.can_sign('recordings', test.uid('va')::text || '/' || :'a_tm_p' || '.m4a'), '팀 삭제 뒤 서명');
select test.login('va');
select test.ok(test.feed_has(:'a_tm_p'), '팀 삭제 뒤 글쓴이');

-- 숨김 글·업로드 중 글은 글쓴이만 (숨김 글은 mine 에 hidden=true 로)
select test.admin();
update public.posts set hidden_at = now(), hidden_reason = 'moderator' where id = :'a_pub_p';
select test.login('vs');
select test.ok(not test.feed_has(:'a_pub_p'), '숨김 글 낯선 사람');
select test.ok(not storage_mock.can_sign('recordings', test.uid('va')::text || '/' || :'a_pub_p' || '.m4a'), '숨김 글 서명');
select test.login('va');
select test.eq((select f.hidden from public.get_feed('mine') f where f.id = :'a_pub_p'), true, 'mine 에 숨김 글 포함');
select test.ok(test.feed_has(:'a_pub_p'), '글쓴이는 all 에서도 자기 숨김 글을 봄');
select * from public.create_post(test.goal_id(), '업로드 중', '곡', '{}', '드럼', current_date, 'public', null, 'm4a', 10) \gset up_
select storage_mock.upload('recordings', :'up_audio_path', 'audio/mp4', 100);
select test.ok(storage_mock.can_sign('recordings', :'up_audio_path'), '업로드 중 내 파일 서명');
select test.ok(not exists (select 1 from public.get_feed('mine') f where f.id = :'up_post_id'), '업로드 중 글은 피드에 없음');
select test.login('vs');
select test.ok(not storage_mock.can_sign('recordings', :'up_audio_path'), '업로드 중 남의 파일 서명');
select test.admin();
select test.ok(not private.can_view_post_as(p, test.uid('vs')) and private.can_view_post_as(p, test.uid('va')),
               '업로드 중: 규칙상 글쓴이만') from public.posts p where p.id = :'up_post_id';

-- my_post_stats: 내 글만, 200개 넘으면 invalid_input
select test.login('va');
select test.eq((select string_agg(s.status || ':' || s.hidden, ',' order by s.status)
                from public.my_post_stats(array[:'a_pub_p', :'up_post_id', :'l_pub_p']::uuid[]) s),
               'ready:true,uploading:false', 'my_post_stats 내 글만');
select test.throws($$select public.my_post_stats(array(select gen_random_uuid() from generate_series(1, 201)))$$,
                   'invalid_input', 'my_post_stats 201개');

-- 커서 넘기기: published_at 이 마이크로초까지 같은 글 여러 개 + 다른 시각 글
select test.member('vc');
select test.member('vcv');
select test.ready_post('vc') from generate_series(1, 7);              -- 같은 트랜잭션 → 같은 now()
select test.ready_post('vc') as p \gset c_old_
update public.posts set published_at = now() - interval '1 hour' where id = :'c_old_p';
select test.ready_post('vc') as p \gset c_new_
update public.posts set published_at = now() + interval '1 microsecond' where id = :'c_new_p';
select test.login('vcv');
do $$
declare
  want uuid[];
  got uuid[] := '{}';
  page record;
  cur_pub text := null;
  cur_id uuid := null;
  n int;
  rounds int := 0;
begin
  select array_agg(f.id order by f.published_at desc, f.id desc) into want
  from public.get_feed('all', null, null, null, 50) f;
  if (select count(*) from public.get_feed('all', null, null, null, 50) f where f.author_id = md5('vc')::uuid) <> 9 then
    raise exception 'FAIL: 커서 준비';
  end if;
  loop
    rounds := rounds + 1;
    n := 0;
    for page in select f.id, f.published_at from public.get_feed('all', null, cur_pub, cur_id, 2) f loop
      if page.published_at !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$' then
        raise exception 'FAIL: published_at 형식 %', page.published_at;
      end if;
      got := got || page.id;
      cur_pub := page.published_at;
      cur_id := page.id;
      n := n + 1;
    end loop;
    exit when n < 2 or rounds > 20;
  end loop;
  if got is distinct from want then
    raise exception 'FAIL: 커서 넘기기 (got %, want %)', got, want;
  end if;
end
$$;
-- 커서에 id 없이 시각만 주면 그 시각보다 이전 것만
select test.eq((select count(*)::int from public.get_feed('all', null,
                  (select max(f.published_at) from public.get_feed('all') f where f.id <> :'c_new_p'), null, 50) f),
               1, 'id 없는 커서');
select test.eq((select count(*)::int from public.get_feed('all', null, null, null, 0)), 1, 'limit 0 → 1');
select test.ready_post('vc') from generate_series(1, 45);
select test.login('vcv');
select test.eq((select count(*)::int from public.get_feed('all', null, null, null, 1000)), 50, 'limit 큰 값 → 50까지');
select test.eq((select count(*)::int from public.get_feed('all')), 20, 'limit 기본 20');
rollback;
