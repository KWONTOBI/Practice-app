-- 테스트 도우미 (스키마 test). 모두 invoker 함수: 부른 사람(역할) 권한으로 실행돼요.
-- 사용 규칙
-- - test.user / test.member / test.ready_post 는 관리자(postgres)로 바꾼 뒤 일하고, 관리자 상태로 끝나요.
-- - test.post 는 글쓴이로 로그인해서 서버 함수로 글을 만들고, 관리자 상태로 끝나요.
-- - test.login / test.login_anon_user / test.anon 은 이 트랜잭션이 끝날 때까지 그 사람으로 바꿔 둬요.
create schema if not exists test;
grant usage on schema test to anon, authenticated;

-- 이름 → 고정 id (md5)
create or replace function test.uid(name text) returns uuid
language sql immutable
as $$ select md5(name)::uuid $$;

-- 관리자로 (역할 되돌리기 + 로그인 정보 비우기)
create or replace function test.admin() returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- 로그인 (Supabase 의 authenticated 역할 + JWT sub)
create or replace function test.login(name text) returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    json_build_object('sub', md5(name)::uuid, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
end;
$$;

-- 익명 로그인 (is_anonymous 클레임)
create or replace function test.login_anon_user(name text) returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims',
    json_build_object('sub', md5(name)::uuid, 'role', 'authenticated', 'is_anonymous', true)::text, true);
  execute 'set local role authenticated';
end;
$$;

-- 로그인 안 한 사람 (anon 역할)
create or replace function test.anon() returns void
language plpgsql
as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  execute 'set local role anon';
end;
$$;

-- 조건이 참이 아니면 실패
create or replace function test.ok(cond boolean, label text) returns void
language plpgsql
as $$
begin
  if cond is not true then
    raise exception 'FAIL: %', label;
  end if;
end;
$$;

-- 두 값이 같지 않으면 실패 (무엇이 왔는지 보여 줌)
create or replace function test.eq(got anyelement, want anyelement, label text) returns void
language plpgsql
as $$
begin
  if got is distinct from want then
    raise exception 'FAIL: % (got %, want %)', label, got, want;
  end if;
end;
$$;

-- SQL 을 하위 블록에서 실행해서, 에러 메시지(또는 SQLSTATE 5글자)가 msg 와 같아야 통과
create or replace function test.throws(sql text, msg text, label text) returns void
language plpgsql
as $$
declare
  got_msg text;
  got_state text;
begin
  begin
    execute sql;
  exception when others then
    get stacked diagnostics got_msg = message_text, got_state = returned_sqlstate;
    if got_msg = msg or got_state = msg then
      return;
    end if;
    raise exception 'FAIL: % (want %, got % / %)', label, msg, got_state, got_msg;
  end;
  raise exception 'FAIL: % (want %, but no error)', label, msg;
end;
$$;

-- 에러가 나지 않아야 통과
create or replace function test.no_error(sql text, label text) returns void
language plpgsql
as $$
declare
  got_msg text;
  got_state text;
begin
  execute sql;
exception when others then
  get stacked diagnostics got_msg = message_text, got_state = returned_sqlstate;
  raise exception 'FAIL: % (got % / %)', label, got_state, got_msg;
end;
$$;

-- auth.users 한 명 (없으면 만듦). 이메일 name@example.com
create or replace function test.user(name text) returns uuid
language plpgsql
as $$
begin
  perform test.admin();
  insert into auth.users (id, email) values (md5(name)::uuid, name || '@example.com')
  on conflict (id) do nothing;
  return md5(name)::uuid;
end;
$$;

-- 나눔 회원 (현재 약관 + 프로필: 닉네임 = name, 악기 '드럼'). 미성년이면 보호자 동의도
create or replace function test.member(name text, minor_until date default null) returns uuid
language plpgsql
as $$
declare
  u uuid := test.user(name);
begin
  insert into private.member_status (user_id, minor_until, terms_version)
  values (u, minor_until, private.setting('terms_version'))
  on conflict (user_id) do nothing;
  if minor_until is not null then
    insert into private.guardian_consents (child_id, guardian_email_hash, guardian_email_masked, consent_version)
    values (u, private.email_hash('parent-' || name || '@example.com'), 'p***@e***.com', 'guardian-1')
    on conflict (child_id) do nothing;
  end if;
  insert into public.profiles (id, nickname, instrument) values (u, name, '드럼')
  on conflict (id) do nothing;
  return u;
end;
$$;

-- 이름 → 같은 날 안 겹치는 목표 id
create or replace function test.goal_id() returns text
language sql volatile
as $$ select 'g' || replace(gen_random_uuid()::text, '-', '') $$;

-- 서버 함수로 글 하나 끝까지 (create_post → 업로드 흉내 → finish_post). 끝나면 관리자
create or replace function test.post(author text, vis text, team uuid default null) returns uuid
language plpgsql
as $$
declare
  r record;
begin
  perform test.login(author);
  select * into r from public.create_post(test.goal_id(), '오늘의 연습', '곡', '{}'::jsonb, '드럼',
                                          current_date, vis, team, 'm4a', 60);
  perform storage_mock.upload('recordings', r.audio_path, 'audio/mp4', 1000);
  perform public.finish_post(r.post_id);
  perform test.admin();
  return r.post_id;
end;
$$;

-- 관리자가 바로 넣는 공개된 글 (횟수 제한 없이 많이 만들 때). 끝나면 관리자
create or replace function test.ready_post(author text, vis text default 'public', team uuid default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid := gen_random_uuid();
  a uuid := md5(author)::uuid;
begin
  perform test.admin();
  insert into public.posts (id, author_id, client_goal_id, title, goal_type, instrument, practice_date,
                            visibility, team_id, status, audio_path, audio_ext, audio_mime, audio_bytes,
                            duration_sec, published_at)
  values (v_id, a, test.goal_id(), '빠른 글', '기타', '드럼', current_date, vis, team, 'ready',
          a::text || '/' || v_id::text || '.m4a', 'm4a', 'audio/mp4', 1000, 30, now());
  return v_id;
end;
$$;

-- 이미 나눈 글과 같은 목표로 '녹음 바꾸기' 초안을 만들고 파일까지 올림 (finish_post 는 안 부름). 끝나면 관리자
create or replace function test.replace_draft(old_post uuid, ext text default 'm4a') returns uuid
language plpgsql
as $$
declare
  o public.posts%rowtype;
  r record;
begin
  perform test.admin();
  select * into o from public.posts where id = old_post;
  perform set_config('request.jwt.claims', json_build_object('sub', o.author_id, 'role', 'authenticated')::text, true);
  execute 'set local role authenticated';
  select * into r from public.create_post(o.client_goal_id, '새 녹음', '곡', '{}'::jsonb, '드럼', current_date,
                                          'friends', null, ext, 60, true);
  perform storage_mock.upload('recordings', r.audio_path,
                              case when ext = 'webm' then 'audio/webm' else 'audio/mp4' end, 2000);
  perform test.admin();
  return r.post_id;
end;
$$;

-- 팀 하나를 관리자가 바로 만듦 (팀장 + 팀원들). 끝나면 관리자
create or replace function test.team(owner text, members text[] default '{}') returns uuid
language plpgsql
as $$
declare
  t uuid := gen_random_uuid();
  m text;
  i int := 0;
begin
  perform test.admin();
  insert into public.teams (id, name, owner_id, invite_code)
  values (t, '팀' || substr(md5(t::text), 1, 6), md5(owner)::uuid, private.new_invite_code());
  insert into public.team_members (team_id, user_id, joined_at) values (t, md5(owner)::uuid, now() - interval '1 hour');
  foreach m in array members loop
    i := i + 1;
    insert into public.team_members (team_id, user_id, joined_at)
    values (t, md5(m)::uuid, now() - interval '1 hour' + i * interval '1 second');
  end loop;
  return t;
end;
$$;

-- 두 사람을 관리자가 바로 친구로
create or replace function test.befriend(a text, b text) returns void
language plpgsql
as $$
begin
  perform test.admin();
  insert into public.friendships (user_a, user_b)
  values (least(md5(a)::uuid, md5(b)::uuid), greatest(md5(a)::uuid, md5(b)::uuid))
  on conflict do nothing;
end;
$$;

-- 횟수 기록 비우기 (많이 만들어야 하는 테스트용)
create or replace function test.reset_rates() returns void
language plpgsql
as $$
begin
  perform test.admin();
  delete from private.rate_events;
end;
$$;

-- 지금 로그인한 사람의 get_feed('all') 에 글이 있나 (에러가 나면 = 못 봄)
create or replace function test.feed_has(post uuid) returns boolean
language plpgsql
as $$
begin
  return exists (select 1 from public.get_feed('all', null, null, null, 50) f where f.id = post);
exception when others then
  return false;
end;
$$;

grant execute on all functions in schema test to anon, authenticated;
