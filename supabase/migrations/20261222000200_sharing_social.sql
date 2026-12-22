-- 1.1 나눔 ② 사람 사이: 친구, 차단, 팀, 글, 반응(좋아요·싫어요), 신고, 녹음 저장소(버킷·정책),
--               피드·글·친구·팀·안전 서버 함수
-- 실행 순서: 000 → 100 → 이 파일(200) → 300. 여러 번 실행해도 안전해요.
-- 이 파일만 다시 실행해도 괜찮아요: 맨 끝에서 이 파일 서버 함수(+저장소 정책이 부르는 private 함수 2개)의
-- 실행 권한을 다시 줘요. 전체 허용 목록 정리는 파일 300 끝에서 한 번 더.
-- 설계 문서: supabase/SHARING.md (§A)
--
-- 이 파일의 public 표는 모두 RLS 를 켜고 정책·권한을 주지 않아요 → 앱은 서버 함수(RPC)로만 읽고 써요.
-- 잠금 순서(교착 방지): ⓪ auth.users 줄 KEY SHARE → ① 내 member_status 줄 → ② take_rate 권고 잠금
--                      → ③ lock_pair 짝 잠금 → ④ teams 줄 → ⑤ posts 줄 → ⑥ 그 밖의 줄

-- ① 표

-- 친구 요청 (보낸 사람 → 받는 사람)
create table if not exists public.friend_requests (
  from_id uuid references auth.users on delete cascade,
  to_id uuid references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
alter table public.friend_requests enable row level security;
revoke all on table public.friend_requests from anon, authenticated;
create index if not exists friend_requests_to on public.friend_requests (to_id);

-- 친구 (두 사람을 작은 id·큰 id 순서로 한 줄)
create table if not exists public.friendships (
  user_a uuid references auth.users on delete cascade,
  user_b uuid references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b)
);
alter table public.friendships enable row level security;
revoke all on table public.friendships from anon, authenticated;
create index if not exists friendships_user_b on public.friendships (user_b);

-- 차단 (차단한 사람 → 차단당한 사람). 효과는 양방향 (서로 안 보임)
create table if not exists public.blocks (
  blocker_id uuid references auth.users on delete cascade,
  blocked_id uuid references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
alter table public.blocks enable row level security;
revoke all on table public.blocks from anon, authenticated;
create index if not exists blocks_blocked on public.blocks (blocked_id);

-- 팀 (팀장은 owner_id 에만 저장)
create table if not exists public.teams (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 20 and name !~ '[[:cntrl:]]'),
  owner_id uuid not null references auth.users on delete cascade,
  invite_code text not null unique check (invite_code ~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$'),
  created_at timestamptz not null default now()
);
alter table public.teams enable row level security;
revoke all on table public.teams from anon, authenticated;
create index if not exists teams_owner on public.teams (owner_id);

-- 팀원 (팀장도 한 줄. 역할 열 없음 → teams.owner_id 로 계산)
create table if not exists public.team_members (
  team_id uuid references public.teams on delete cascade,
  user_id uuid references auth.users on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (team_id, user_id)
);
alter table public.team_members enable row level security;
revoke all on table public.team_members from anon, authenticated;
create index if not exists team_members_user on public.team_members (user_id);
create index if not exists team_members_order on public.team_members (team_id, joined_at, user_id);

-- 나눈 글 (녹음 1개 + 목표 내용). 녹음은 바꿀 수 없고 범위 바꾸기·지우기만
create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null references auth.users on delete cascade,
  client_goal_id text not null check (client_goal_id ~ '^[A-Za-z0-9_-]{1,64}$'),
  title text not null check (char_length(title) between 1 and 60 and title !~ '[[:cntrl:]]'),
  goal_type text not null check (goal_type in ('교재', '앨범', '곡', '릭', '기타')),
  details jsonb not null default '{}'
    check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 2048),
  instrument text not null check (char_length(btrim(instrument)) between 1 and 20),
  practice_date date not null,
  visibility text not null check (visibility in ('friends', 'team', 'public')),
  team_id uuid references public.teams on delete set null,
  status text not null default 'uploading' check (status in ('uploading', 'ready')),
  audio_path text not null unique,                   -- '{author_id}/{id}.{ext}' 서버가 만듦
  audio_ext text not null check (audio_ext in ('m4a', 'webm')),
  audio_mime text,
  audio_bytes bigint,
  duration_sec int check (duration_sec between 1 and 900),
  hidden_at timestamptz,
  hidden_reason text check (hidden_reason in ('reports', 'moderator')),
  review_locked boolean not null default false,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  -- 녹음 바꾸기 초안: 올리기가 끝나면(finish_post) 같은 목표의 이 ready 글을 지움. 그때까지 옛 글은 그대로 보임
  --   FK 를 걸지 않음 (옛 글이 먼저 지워져도 됨. 글 지우기·탈퇴와 잠금이 엉키지 않게)
  replaces_post_id uuid,
  -- 'team ⇔ team_id not null' 로 쓰면 안 됨 (팀이 지워지면 team_id 가 null 이 되어야 해서)
  check (visibility = 'team' or team_id is null),
  check (status = 'uploading' or (audio_mime is not null and audio_bytes is not null and published_at is not null)),
  constraint posts_replaces_draft_only check (replaces_post_id is null or status = 'uploading')
);
alter table public.posts enable row level security;
revoke all on table public.posts from anon, authenticated;
-- 예전에 만든 표 맞추기: 목표 하나에 글 하나(unique) → ready 하나 + 올리는 중 초안 하나 (아래 색인 2개)
alter table public.posts add column if not exists replaces_post_id uuid;
alter table public.posts drop constraint if exists posts_author_id_client_goal_id_key;
do $$
begin
  if not exists (select 1 from pg_constraint c
                 where c.conrelid = 'public.posts'::regclass and c.conname = 'posts_replaces_draft_only') then
    alter table public.posts add constraint posts_replaces_draft_only
      check (replaces_post_id is null or status = 'uploading');
  end if;
end $$;
create unique index if not exists posts_goal_ready on public.posts (author_id, client_goal_id)
  where status = 'ready';
create unique index if not exists posts_goal_uploading on public.posts (author_id, client_goal_id)
  where status = 'uploading';
-- 피드 순서 색인. 피드 조건은 status = 'ready' 뿐이라(내 숨긴 글도 보임) 색인도 같은 조건으로
create index if not exists posts_ready_order on public.posts (published_at desc, id desc) where status = 'ready';
drop index if exists public.posts_feed;            -- 예전 색인 (hidden_at 조건 때문에 피드가 못 씀)
create index if not exists posts_author_created on public.posts (author_id, created_at desc);
create index if not exists posts_team on public.posts (team_id) where team_id is not null;

-- 반응 (한 사람이 한 글에 좋아요 또는 싫어요 하나). 개수는 저장하지 않고 읽을 때 셈
create table if not exists public.reactions (
  post_id uuid not null references public.posts on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  post_author_id uuid not null,                      -- 트리거가 posts 에서 채움
  kind text not null check (kind in ('like', 'dislike')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (post_id, user_id),
  check (user_id <> post_author_id)
);
alter table public.reactions enable row level security;
revoke all on table public.reactions from anon, authenticated;
create index if not exists reactions_user_kind on public.reactions (user_id, kind);
create index if not exists reactions_post on public.reactions (post_id);
create index if not exists reactions_dislike_author on public.reactions (user_id, post_author_id, updated_at)
  where kind = 'dislike';

-- 신고 (글이 지워져도 기록은 남음: post_id 는 null, 제목은 post_title 에)
--   신고당한 사람이 탈퇴해도 기록은 남음: target_user_id 는 null, 닉네임은 target_nickname 에,
--   탈퇴 시각은 target_deleted_at 에 (300 의 탈퇴 트리거가 적음). 1년 뒤 purge_all 이 지움
create table if not exists public.reports (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('post', 'user')),
  reporter_id uuid references auth.users on delete set null,
  post_id uuid references public.posts on delete set null,
  post_title text,                                   -- 신고 당시 제목 (증거용)
  target_user_id uuid references auth.users on delete set null,
  target_nickname text,                              -- 신고 당시 닉네임 (증거용)
  target_deleted_at timestamptz,                     -- 신고당한 사람이 탈퇴한 시각
  reason text not null check (reason in ('spam', 'abuse', 'hate', 'sexual', 'violence',
                                         'privacy', 'copyright', 'child_safety', 'other')),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.reports enable row level security;
revoke all on table public.reports from anon, authenticated;
revoke all on sequence public.reports_id_seq from anon, authenticated;
-- 예전에 만든 표 맞추기 (탈퇴하면 신고가 같이 지워지던 것 → 남김)
alter table public.reports add column if not exists target_nickname text;
alter table public.reports add column if not exists target_deleted_at timestamptz;
alter table public.reports alter column target_user_id drop not null;
do $$
declare
  c record;
begin
  -- target_user_id 의 FK 가 'on delete set null' 이 아니면 바꿈 (이미 맞으면 손대지 않음: auth.users 잠금을 줄이려고)
  for c in select k.conname from pg_constraint k
           where k.conrelid = 'public.reports'::regclass and k.contype = 'f' and k.confdeltype <> 'n'
             and k.conkey = array[(select a.attnum from pg_attribute a
                                   where a.attrelid = 'public.reports'::regclass
                                     and a.attname = 'target_user_id')]::smallint[] loop
    execute format('alter table public.reports drop constraint %I', c.conname);
  end loop;
  if not exists (select 1 from pg_constraint k
                 where k.conrelid = 'public.reports'::regclass and k.contype = 'f'
                   and k.conkey = array[(select a.attnum from pg_attribute a
                                         where a.attrelid = 'public.reports'::regclass
                                           and a.attname = 'target_user_id')]::smallint[]) then
    alter table public.reports add constraint reports_target_user_id_fkey
      foreign key (target_user_id) references auth.users on delete set null;
  end if;
end $$;
create unique index if not exists reports_one_per_post on public.reports (reporter_id, post_id)
  where post_id is not null;                         -- 같은 사람이 같은 글을 두 번 신고하지 못함
create index if not exists reports_open_post on public.reports (post_id) where status = 'open';
create index if not exists reports_target on public.reports (target_user_id, status);

-- ② 관계 도우미 (private)

create or replace function private.are_friends(a uuid, b uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.friendships f
                 where f.user_a = least(a, b) and f.user_b = greatest(a, b))
$$;
revoke all on function private.are_friends(uuid, uuid) from public, anon, authenticated;

-- 둘 중 누구든 상대를 차단했는지 (양방향)
create or replace function private.blocked_between(a uuid, b uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.blocks k
                 where (k.blocker_id = a and k.blocked_id = b) or (k.blocker_id = b and k.blocked_id = a))
$$;
revoke all on function private.blocked_between(uuid, uuid) from public, anon, authenticated;

create or replace function private.in_team(u uuid, t uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.team_members m where m.team_id = t and m.user_id = u)
$$;
revoke all on function private.in_team(uuid, uuid) from public, anon, authenticated;

-- 보는 규칙 (유일한 규칙: 저장소·피드·반응·신고가 모두 이것만 씀)
create or replace function private.can_view_post_as(p public.posts, viewer uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select coalesce(viewer is not null and (
    p.author_id = viewer
    or ( p.status = 'ready' and p.hidden_at is null
     and private.can_read(viewer) and private.is_active(p.author_id)
     and not private.blocked_between(viewer, p.author_id)
     and not exists (select 1 from public.reports r where r.reporter_id = viewer and r.post_id = p.id)
     and case p.visibility
           when 'public'  then true
           when 'friends' then private.are_friends(viewer, p.author_id)
           when 'team'    then p.team_id is not null and private.in_team(viewer, p.team_id)
                               and private.in_team(p.author_id, p.team_id)
           else false end)), false)
$$;
revoke all on function private.can_view_post_as(public.posts, uuid) from public, anon, authenticated;

-- 저장소 보기 정책이 부름: 이 경로의 글을 지금 로그인한 사람이 볼 수 있나
create or replace function private.can_view_audio(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.posts p
                 where p.audio_path = p_name and private.can_view_post_as(p, auth.uid()))
$$;
revoke all on function private.can_view_audio(text) from public, anon, authenticated;

-- 저장소 넣기 정책이 부름: 내 24시간 안 '업로드 중' 초안의 경로일 때만 올릴 수 있음
create or replace function private.can_attach_audio(p_name text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from public.posts p
                 where p.audio_path = p_name
                   and p.author_id = auth.uid()
                   and p.status = 'uploading'
                   and p.created_at > now() - interval '24 hours')
     and private.is_active(auth.uid())
$$;
revoke all on function private.can_attach_audio(text) from public, anon, authenticated;

-- 팀장이 떠날 때: 가장 먼저 들어온 팀원(같으면 user_id 순)에게 넘김. 남은 사람이 없으면 팀 삭제
--   다음 팀장의 auth.users 줄을 KEY SHARE 로 잡음: 그 사람이 같은 순간 탈퇴 중이면 끝날 때까지 기다렸다가
--   (지워졌으면) 다음 사람을 고름 → owner_id FK 에러 없음. 한 문장으로 여러 명을 지울 때도 같음
create or replace function private.hand_over_team(p_team uuid, p_user uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  t public.teams%rowtype;
  next_owner uuid;
begin
  select * into t from public.teams x where x.id = p_team for update;
  if not found or t.owner_id <> p_user then
    return;
  end if;
  select m.user_id into next_owner from public.team_members m
  join auth.users u on u.id = m.user_id
  where m.team_id = p_team and m.user_id <> p_user
  order by m.joined_at, m.user_id
  limit 1
  for key share of u;
  if next_owner is null then
    delete from public.teams x where x.id = p_team;   -- 팀 글의 team_id 는 FK 로 null (쓴 사람만 봄)
  else
    update public.teams x set owner_id = next_owner where x.id = p_team;
  end if;
end;
$$;
revoke all on function private.hand_over_team(uuid, uuid) from public, anon, authenticated;

-- 이 사람이 팀장인 팀을 모두 넘김 (계정 삭제 트리거가 부름). id 순서로 잠가 교착 방지
create or replace function private.hand_over_teams(p_user uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  tid uuid;
begin
  for tid in select x.id from public.teams x where x.owner_id = p_user order by x.id loop
    perform private.hand_over_team(tid, p_user);
  end loop;
end;
$$;
revoke all on function private.hand_over_teams(uuid) from public, anon, authenticated;

-- 초대 코드 8글자 (헷갈리는 0·O·1·I·L 뺀 알파벳)
create or replace function private.new_invite_code()
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  b bytea := extensions.gen_random_bytes(8);
  code text := '';
begin
  for i in 0..7 loop
    code := code || substr(alphabet, (get_byte(b, i) % 31) + 1, 1);
  end loop;
  return code;
end;
$$;
revoke all on function private.new_invite_code() from public, anon, authenticated;

-- ③ 반응 트리거: 어떤 길로 넣든(관리자 포함) 싫어요 규칙을 지킴
create or replace function private.reactions_guard()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  p public.posts%rowtype;
  likes int;
  dislikes int;
  recent int;
begin
  if tg_op = 'UPDATE' and (new.post_id is distinct from old.post_id or new.user_id is distinct from old.user_id) then
    raise exception 'invalid_input';
  end if;
  -- 같은 사람의 반응을 한 줄로 세움 (동시에 싫어요 두 번 막기)
  perform 1 from private.member_status m where m.user_id = new.user_id for update;
  if not found then
    raise exception 'not_registered';
  end if;
  select * into p from public.posts x where x.id = new.post_id;
  if not found or not private.can_view_post_as(p, new.user_id) then
    raise exception 'not_found';
  end if;
  if p.author_id = new.user_id then
    raise exception 'own_post';
  end if;
  perform private.lock_pair(new.user_id, p.author_id);   -- 차단과 순서 맞춤
  if private.blocked_between(new.user_id, p.author_id) then
    raise exception 'not_found';
  end if;
  new.post_author_id := p.author_id;

  if new.kind = 'dislike' and (tg_op = 'INSERT' or old.kind <> 'dislike') then
    -- 지금 남아 있는 좋아요(이 글 뺌) 10개마다 싫어요 1번
    select count(*) filter (where r.kind = 'like'), count(*) filter (where r.kind = 'dislike')
      into likes, dislikes
    from public.reactions r
    where r.user_id = new.user_id and r.post_id <> new.post_id;
    if dislikes + 1 > likes / 10 then
      raise exception 'dislike_not_allowed';
    end if;
    -- 같은 글쓴이에게 7일 안 싫어요 2개까지
    select count(*) into recent
    from public.reactions r
    where r.user_id = new.user_id and r.post_author_id = p.author_id and r.post_id <> new.post_id
      and r.kind = 'dislike' and r.updated_at > now() - interval '7 days';
    if recent >= 2 then
      raise exception 'dislike_author_limit';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function private.reactions_guard() from public, anon, authenticated;

drop trigger if exists reactions_guard on public.reactions;
create trigger reactions_guard before insert or update on public.reactions
  for each row execute function private.reactions_guard();

-- ④ 녹음 저장소: 비공개 버킷, 16MiB(16777216 바이트, 15분 × 128kbps ≈ 14.4MB), 소리 파일만
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 16777216,
        array['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/webm'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 넣기: 내 폴더 + 내 '업로드 중' 초안의 정확한 경로만
drop policy if exists recordings_insert on storage.objects;
create policy recordings_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'recordings'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and private.can_attach_audio(name));
-- 보기(서명 주소 만들기): 내 폴더, 또는 보는 규칙을 통과한 글
drop policy if exists recordings_select on storage.objects;
create policy recordings_select on storage.objects for select to authenticated
  using (bucket_id = 'recordings'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or private.can_view_audio(name)));
-- 지우기: 내 폴더만
drop policy if exists recordings_delete on storage.objects;
create policy recordings_delete on storage.objects for delete to authenticated
  using (bucket_id = 'recordings' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- UPDATE 정책 없음 (덮어쓰기·이동·녹음 바꿔치기 불가)

-- ⑤ 글 서버 함수

-- 글 만들기 1단계: '업로드 중' 초안을 만들고 녹음을 올릴 경로를 돌려줌
--   같은 목표에 이미 나눈(ready) 글이 있으면: p_replace 가 아니면 already_shared.
--   p_replace 면 검사·횟수·200개 확인을 다 통과한 뒤에 옛 글 옆에 '바꾸기 초안'을 만듦 (옛 글은 그대로 보임).
--   옛 글은 finish_post 가 새 글을 공개하는 순간 같은 트랜잭션에서 지움 → 중간에 실패해도 옛 글이 남음
--   예전 10개 인자 함수는 지움 (둘 다 있으면 PostgREST 가 어느 것을 부를지 못 고름)
drop function if exists public.create_post(text, text, text, jsonb, text, date, text, uuid, text, int);
create or replace function public.create_post(
  p_client_goal_id text, p_title text, p_goal_type text, p_details jsonb, p_instrument text,
  p_practice_date date, p_visibility text, p_team_id uuid, p_audio_ext text, p_duration_sec int,
  p_replace boolean default false)
returns table (post_id uuid, audio_path text)
language plpgsql volatile security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_writer();
  v_title text := btrim(p_title);
  v_instrument text := btrim(p_instrument);
  v_details jsonb := coalesce(p_details, '{}'::jsonb);
  v_id uuid;
  v_path text;
  v_old uuid;
  prev public.posts%rowtype;
  dv text;
begin
  -- 1) 24시간 지난 내 초안 정리
  delete from public.posts x
  where x.author_id = me and x.status = 'uploading' and x.created_at <= now() - interval '24 hours';

  -- 2) 검사
  if p_client_goal_id is null or p_client_goal_id !~ '^[A-Za-z0-9_-]{1,64}$'
     or v_title is null or char_length(v_title) not between 1 and 60 or v_title ~ '[[:cntrl:]]'
     or p_goal_type is null or p_goal_type not in ('교재', '앨범', '곡', '릭', '기타')
     or not private.valid_details(p_goal_type, v_details)
     or v_instrument is null or char_length(v_instrument) not between 1 and 20 or v_instrument ~ '[[:cntrl:]]'
     or p_practice_date is null
     or p_practice_date not between current_date - 366 and current_date + 1
     or p_audio_ext is null or p_audio_ext not in ('m4a', 'webm')
     or (p_duration_sec is not null and p_duration_sec not between 1 and 900)
     or p_visibility is null or p_visibility not in ('friends', 'team', 'public')
     or (p_visibility <> 'team' and p_team_id is not null) then
    raise exception 'invalid_input';
  end if;
  if p_visibility = 'team' and p_team_id is null then
    raise exception 'team_required';
  end if;
  if p_visibility = 'team' and not private.in_team(me, p_team_id) then
    raise exception 'not_team_member';
  end if;
  if p_visibility = 'public' and private.is_minor(me) then
    raise exception 'minor_public_not_allowed';
  end if;
  perform private.check_text(v_title, true);
  perform private.check_text(v_instrument, true);   -- 악기('기타(직접 입력)')도 피드에 보이니 같은 거르기
  for dv in select e.value from jsonb_each_text(v_details) e loop
    perform private.check_text(dv, true);
  end loop;

  -- 3) 같은 목표의 글: 이미 나눈 글(ready)이 있으면 바꾸기일 때만 계속
  select x.id into v_old from public.posts x
  where x.author_id = me and x.client_goal_id = p_client_goal_id and x.status = 'ready'
  for update;
  if v_old is not null and not coalesce(p_replace, false) then
    raise exception 'already_shared';
  end if;
  --    올리다 만 초안이 있으면: 파일 형식이 같으면 다시 씀(횟수 안 씀), 다르면 지우고 새로
  select * into prev from public.posts x
  where x.author_id = me and x.client_goal_id = p_client_goal_id and x.status = 'uploading'
  for update;
  if found then
    if prev.audio_ext = p_audio_ext then
      update public.posts x
      set title = v_title, goal_type = p_goal_type, details = v_details, instrument = v_instrument,
          practice_date = p_practice_date, duration_sec = p_duration_sec,
          visibility = p_visibility, team_id = p_team_id, replaces_post_id = v_old
      where x.id = prev.id;
      return query select prev.id, prev.audio_path;
      return;
    end if;
    delete from public.posts x where x.id = prev.id;
  end if;

  -- 4) 글이 없는 내 파일(올리다 만 초안 등)이 20개 이상이면 막음 → 앱이 my_orphan_files 로 지우고 다시 시도
  --    (o.name like '내id/%' 로 써야 저장소의 (bucket_id, name) 색인을 씀)
  if (select count(*) from (select 1 from storage.objects o
                            where o.bucket_id = 'recordings' and o.name like me::text || '/%'
                              and not exists (select 1 from public.posts p where p.audio_path = o.name)
                            limit 20) z) >= 20 then
    raise exception 'rate_limited';
  end if;
  -- 5) 하루 10개
  if not private.take_rate(me, 'post', 10, interval '1 day') then
    raise exception 'rate_limited';
  end if;
  -- 6) 글 200개까지 (바꿀 옛 글은 곧 지워지니 세지 않음)
  if (select count(*) from public.posts x where x.author_id = me and x.id is distinct from v_old) >= 200 then
    raise exception 'too_many_posts';
  end if;
  -- 7) 넣기
  v_id := gen_random_uuid();
  v_path := me::text || '/' || v_id::text || '.' || p_audio_ext;
  insert into public.posts (id, author_id, client_goal_id, title, goal_type, details, instrument,
                            practice_date, visibility, team_id, audio_path, audio_ext, duration_sec,
                            replaces_post_id)
  values (v_id, me, p_client_goal_id, v_title, p_goal_type, v_details, v_instrument,
          p_practice_date, p_visibility, p_team_id, v_path, p_audio_ext, p_duration_sec, v_old);
  return query select v_id, v_path;
end;
$$;
revoke all on function public.create_post(text, text, text, jsonb, text, date, text, uuid, text, int, boolean)
  from public, anon, authenticated;

-- 글 만들기 3단계: 올라간 파일을 확인하고 공개(ready)
--   바꾸기 초안이면 같은 트랜잭션에서 옛 글을 지우고 옛 녹음 경로를 돌려줌 (앱이 그 파일을 지움). 아니면 null
--   예전에는 돌려주는 값이 없었음(void) → 모양이 바뀌면 create or replace 가 안 되니 그때만 지우고 다시 만듦
do $$
begin
  if to_regprocedure('public.finish_post(uuid)') is not null
     and (select p.prorettype from pg_proc p where p.oid = to_regprocedure('public.finish_post(uuid)'))
         <> 'text'::regtype then
    drop function public.finish_post(uuid);
  end if;
end $$;
create or replace function public.finish_post(p_post_id uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_writer();
  p public.posts%rowtype;
  md jsonb;
  v_size bigint;
  v_mime text;
  v_old_path text;
begin
  select * into p from public.posts x where x.id = p_post_id for update;
  if not found or p.author_id <> me then
    raise exception 'not_found';
  end if;
  if p.status = 'ready' then
    return null;
  end if;
  -- 바꾸기: 옛 글을 지움 (반응은 같이 지워지고, 신고 기록은 제목과 함께 남음). 이미 지워졌으면 그냥 넘어감
  --   아래 파일 검사에서 에러가 나면 트랜잭션 전체가 취소되어 옛 글은 그대로 남음
  if p.replaces_post_id is not null then
    delete from public.posts x
    where x.id = p.replaces_post_id and x.author_id = me and x.status = 'ready'
      and x.client_goal_id = p.client_goal_id
    returning x.audio_path into v_old_path;
  end if;
  if exists (select 1 from public.posts x
             where x.author_id = me and x.client_goal_id = p.client_goal_id
               and x.status = 'ready' and x.id <> p.id) then
    raise exception 'already_shared';
  end if;
  select o.metadata into md from storage.objects o
  where o.bucket_id = 'recordings' and o.name = p.audio_path;
  if not found then
    raise exception 'upload_missing';
  end if;
  v_mime := lower(btrim(split_part(coalesce(md ->> 'mimetype', ''), ';', 1)));
  if coalesce(md ->> 'size', '') !~ '^[0-9]{1,18}$' then
    raise exception 'upload_invalid';
  end if;
  v_size := (md ->> 'size')::bigint;
  if v_size < 1 or v_size > 16777216                 -- 16MiB (버킷 한도와 같음)
     or (p.audio_ext = 'm4a' and v_mime not in ('audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac'))
     or (p.audio_ext = 'webm' and v_mime <> 'audio/webm') then
    raise exception 'upload_invalid';
  end if;
  update public.posts x
  set status = 'ready', published_at = now(), audio_mime = v_mime, audio_bytes = v_size,
      replaces_post_id = null
  where x.id = p.id;
  return v_old_path;
end;
$$;
revoke all on function public.finish_post(uuid) from public, anon, authenticated;

-- 이 목표로 나눈 내 글 (앱이 목표와 글의 연결을 잃었을 때 다시 찾음. 예: 한 기기에서 두 계정을 쓴 뒤)
--   ready 를 먼저, 없으면 올리는 중 초안. 없으면 0줄
create or replace function public.my_post_for_goal(p_client_goal_id text)
returns table (post_id uuid, status text, visibility text, team_id uuid)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_user();
begin
  if p_client_goal_id is null or p_client_goal_id !~ '^[A-Za-z0-9_-]{1,64}$' then
    return;
  end if;
  return query
    select x.id, x.status, x.visibility, x.team_id
    from public.posts x
    where x.author_id = me and x.client_goal_id = p_client_goal_id
    order by (x.status = 'ready') desc, x.created_at desc
    limit 1;
end;
$$;
revoke all on function public.my_post_for_goal(text) from public, anon, authenticated;

-- 공개 범위 바꾸기 (글쓴이만)
create or replace function public.update_post_audience(p_post_id uuid, p_visibility text, p_team_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_writer();
  p public.posts%rowtype;
begin
  select * into p from public.posts x where x.id = p_post_id for update;
  if not found or p.author_id <> me then
    raise exception 'not_found';
  end if;
  if p_visibility is null or p_visibility not in ('friends', 'team', 'public')
     or (p_visibility <> 'team' and p_team_id is not null) then
    raise exception 'invalid_input';
  end if;
  if p_visibility = 'team' and p_team_id is null then
    raise exception 'team_required';
  end if;
  if p_visibility = 'team' and not private.in_team(me, p_team_id) then
    raise exception 'not_team_member';
  end if;
  if p_visibility = 'public' and private.is_minor(me) then
    raise exception 'minor_public_not_allowed';
  end if;
  update public.posts x set visibility = p_visibility, team_id = p_team_id where x.id = p.id;
end;
$$;
revoke all on function public.update_post_audience(uuid, text, uuid) from public, anon, authenticated;

-- 글 지우기 (정지·동의 철회 중에도 됨). 반응은 같이 지워지고 신고는 post_id 만 비움. 파일 경로를 돌려줌 → 앱이 파일 삭제
create or replace function public.delete_post(p_post_id uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  v_path text;
begin
  delete from public.posts x where x.id = p_post_id and x.author_id = me
  returning x.audio_path into v_path;
  if v_path is null then
    raise exception 'not_found';
  end if;
  return v_path;
end;
$$;
revoke all on function public.delete_post(uuid) from public, anon, authenticated;

-- 내 폴더에 남은, 글이 없는 파일 이름 (앱이 함께 탭을 열 때 지움)
create or replace function public.my_orphan_files()
returns setof text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  return query
  select o.name from storage.objects o
  where o.bucket_id = 'recordings'
    and (storage.foldername(o.name))[1] = me::text
    and not exists (select 1 from public.posts p where p.audio_path = o.name)
  order by o.name
  limit 100;
end;
$$;
revoke all on function public.my_orphan_files() from public, anon, authenticated;

-- 피드: 범위 all | friends | team | mine. 정렬 (published_at desc, id desc). 커서는 받은 문자열 그대로
create or replace function public.get_feed(p_scope text, p_team_id uuid default null,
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
          when 'mine' then p.author_id = me                                   -- 숨김 포함
          when 'all' then private.can_view_post_as(p, me)
          when 'friends' then p.author_id <> me and private.are_friends(me, p.author_id)
                              and private.can_view_post_as(p, me)
          when 'team' then p.visibility = 'team' and p.team_id is not null
                           and (p.team_id = p_team_id or (p_team_id is null and private.in_team(me, p.team_id)))
                           and private.can_view_post_as(p, me)
          else false
        end
  order by p.published_at desc, p.id desc
  limit lim;
end;
$$;
revoke all on function public.get_feed(text, uuid, text, uuid, int) from public, anon, authenticated;

-- 내 글들의 지금 상태 (폰의 나눔 상태를 맞춤). id 200개까지
create or replace function public.my_post_stats(p_post_ids uuid[])
returns table (post_id uuid, status text, visibility text, team_id uuid, like_count int, dislike_count int,
  hidden boolean)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_user();
begin
  if coalesce(cardinality(p_post_ids), 0) > 200 then
    raise exception 'invalid_input';
  end if;
  return query
  select p.id, p.status, p.visibility, p.team_id,
         (select count(*)::int from public.reactions r where r.post_id = p.id and r.kind = 'like'),
         (select count(*)::int from public.reactions r where r.post_id = p.id and r.kind = 'dislike'),
         p.hidden_at is not null
  from public.posts p
  where p.author_id = me and p.id = any (coalesce(p_post_ids, '{}'::uuid[]));
end;
$$;
revoke all on function public.my_post_stats(uuid[]) from public, anon, authenticated;

-- 좋아요·싫어요 누르기 / 바꾸기 / 지우기(null). 규칙 검사는 반응 트리거가 함
create or replace function public.set_reaction(p_post_id uuid, p_kind text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid;
  cur text;
  v_author uuid;
  p public.posts%rowtype;
begin
  if p_kind is null then
    me := private.require_user();
    delete from public.reactions r where r.post_id = p_post_id and r.user_id = me;   -- 지우기는 절대 안 막음
  else
    me := private.require_writer();
    if p_kind not in ('like', 'dislike') then
      raise exception 'invalid_input';
    end if;
    if not private.take_rate(me, 'react', 300, interval '1 hour') then
      raise exception 'rate_limited';
    end if;
    -- 짝 잠금을 반응 줄 잠금보다 먼저 (차단과 같은 순서 → 교착 방지)
    select x.author_id into v_author from public.posts x where x.id = p_post_id;
    if v_author is not null then
      perform private.lock_pair(me, v_author);
    end if;
    select r.kind into cur from public.reactions r
    where r.post_id = p_post_id and r.user_id = me
    for update;
    if found then
      if cur <> p_kind then
        update public.reactions r set kind = p_kind where r.post_id = p_post_id and r.user_id = me;
      end if;
    else
      -- ON CONFLICT 는 쓰지 않음. post_author_id 는 트리거가 채움
      insert into public.reactions (post_id, user_id, post_author_id, kind)
      values (p_post_id, me, null, p_kind);
    end if;
  end if;

  select * into p from public.posts x where x.id = p_post_id;
  return jsonb_build_object(
    'like_count', case when found and private.can_view_post_as(p, me)
                       then (select count(*)::int from public.reactions r
                             where r.post_id = p_post_id and r.kind = 'like')
                       else 0 end,
    'my_reaction', (select r.kind from public.reactions r where r.post_id = p_post_id and r.user_id = me),
    'likes_given', (select count(*)::int from public.reactions r where r.user_id = me and r.kind = 'like'),
    'dislikes_used', (select count(*)::int from public.reactions r where r.user_id = me and r.kind = 'dislike'));
end;
$$;
revoke all on function public.set_reaction(uuid, text) from public, anon, authenticated;

-- 내가 지금 누른 좋아요·싫어요 개수
create or replace function public.my_reaction_stats()
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  return jsonb_build_object(
    'likes_given', (select count(*)::int from public.reactions r where r.user_id = me and r.kind = 'like'),
    'dislikes_used', (select count(*)::int from public.reactions r where r.user_id = me and r.kind = 'dislike'));
end;
$$;
revoke all on function public.my_reaction_stats() from public, anon, authenticated;

-- ⑥ 친구

-- 친구 요청 (닉네임 정확히). 게이트 뒤로는 예외 없이 상태 문자열만 돌려줌
create or replace function public.send_friend_request(p_nickname text)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_reader();
  other uuid;
begin
  if not private.take_rate(me, 'friend', 20, interval '1 day') then
    return 'limit';
  end if;
  select p.id into other from public.profiles p
  where lower(p.nickname) = lower(btrim(p_nickname)) and private.is_active(p.id);
  if other is null then
    return 'not_found';
  end if;
  if other = me then
    return 'self';
  end if;
  if private.is_minor(other) and not private.is_minor(me) then
    return 'not_found';            -- 어른이 만 14세 미만에게 먼저 요청 못 함 (있는지도 안 알려 줌)
  end if;
  if exists (select 1 from public.blocks k where k.blocker_id = me and k.blocked_id = other) then
    return 'blocked_by_me';
  end if;
  if exists (select 1 from public.blocks k where k.blocker_id = other and k.blocked_id = me) then
    return 'sent';                 -- 상대가 나를 차단: 아무것도 저장 안 하고 보낸 것처럼
  end if;
  perform private.lock_pair(me, other);
  -- 짝 잠금을 기다리는 동안 차단됐을 수 있어 한 번 더 확인
  if exists (select 1 from public.blocks k where k.blocker_id = me and k.blocked_id = other) then
    return 'blocked_by_me';
  end if;
  if exists (select 1 from public.blocks k where k.blocker_id = other and k.blocked_id = me) then
    return 'sent';
  end if;
  if private.are_friends(me, other) then
    return 'already_friends';
  end if;
  if exists (select 1 from public.friend_requests r where r.from_id = other and r.to_id = me) then
    insert into public.friendships (user_a, user_b) values (least(me, other), greatest(me, other))
    on conflict do nothing;
    delete from public.friend_requests r
    where (r.from_id = me and r.to_id = other) or (r.from_id = other and r.to_id = me);
    return 'accepted';
  end if;
  if exists (select 1 from public.friend_requests r where r.from_id = me and r.to_id = other) then
    return 'already_sent';
  end if;
  -- 보낸 요청 50개: 지금 활동 중인 상대만 셈 (정지·동의 철회된 상대에게 보낸 요청은 목록에 안 보여 취소할 수 없어서)
  if (select count(*) from public.friend_requests r where r.from_id = me and private.is_active(r.to_id)) >= 50
     or (select count(*) from public.friendships f where f.user_a = me or f.user_b = me) >= 500 then
    return 'limit';
  end if;
  insert into public.friend_requests (from_id, to_id) values (me, other);
  return 'sent';
end;
$$;
revoke all on function public.send_friend_request(text) from public, anon, authenticated;

-- 받은 요청 수락(R) / 거절(U). 보낸 사람이 지금 활동 중이 아니면(정지·동의 철회) 수락해도 친구가 되지 않고 요청만 지움
create or replace function public.respond_friend_request(p_from uuid, p_accept boolean)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid;
begin
  if p_accept is null then
    perform private.require_user();
    raise exception 'invalid_input';
  end if;
  if p_accept then
    me := private.require_reader();
  else
    me := private.require_user();
  end if;
  if p_from is null then
    raise exception 'not_found';
  end if;
  perform private.lock_pair(me, p_from);
  if not exists (select 1 from public.friend_requests r where r.from_id = p_from and r.to_id = me) then
    raise exception 'not_found';
  end if;
  if p_accept and not private.blocked_between(me, p_from) and private.is_active(p_from) then
    insert into public.friendships (user_a, user_b) values (least(me, p_from), greatest(me, p_from))
    on conflict do nothing;
  end if;
  delete from public.friend_requests r
  where (r.from_id = p_from and r.to_id = me) or (p_accept and r.from_id = me and r.to_id = p_from);
end;
$$;
revoke all on function public.respond_friend_request(uuid, boolean) from public, anon, authenticated;

-- 보낸 요청 취소
create or replace function public.cancel_friend_request(p_to uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  if p_to is null then
    return;
  end if;
  perform private.lock_pair(me, p_to);
  delete from public.friend_requests r where r.from_id = me and r.to_id = p_to;
end;
$$;
revoke all on function public.cancel_friend_request(uuid) from public, anon, authenticated;

-- 친구 끊기 (나와 그 사람 사이만)
create or replace function public.remove_friend(p_user uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  if p_user is null then
    return;
  end if;
  perform private.lock_pair(me, p_user);
  delete from public.friendships f where f.user_a = least(me, p_user) and f.user_b = greatest(me, p_user);
end;
$$;
revoke all on function public.remove_friend(uuid) from public, anon, authenticated;

-- 친구·받은 요청·보낸 요청 목록 (차단 관계 제외, 정지·동의 철회된 사람 제외)
create or replace function public.list_friends()
returns table (user_id uuid, nickname text, instrument text, state text, since timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_user();
begin
  return query
  select f.uid, pr.nickname, pr.instrument, f.st, f.since_at
  from (
    select case when x.user_a = me then x.user_b else x.user_a end as uid, 'friend'::text as st,
           x.created_at as since_at
    from public.friendships x where x.user_a = me or x.user_b = me
    union all
    select r.from_id, 'incoming'::text, r.created_at from public.friend_requests r where r.to_id = me
    union all
    select r.to_id, 'outgoing'::text, r.created_at from public.friend_requests r where r.from_id = me
  ) f
  join public.profiles pr on pr.id = f.uid
  where not private.blocked_between(me, f.uid) and private.is_active(f.uid)
  order by f.st, lower(pr.nickname);
end;
$$;
revoke all on function public.list_friends() from public, anon, authenticated;

-- ⑦ 팀 (팀을 바꾸는 함수는 전부 teams 줄을 먼저 잠금)

create or replace function public.create_team(p_name text)
returns table (team_id uuid, invite_code text)
language plpgsql volatile security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_writer();
  v_name text := btrim(p_name);
  v_id uuid;
  v_code text;
  tries int := 0;
begin
  if v_name is null or char_length(v_name) not between 2 and 20 or v_name ~ '[[:cntrl:]]' then
    raise exception 'invalid_input';
  end if;
  perform private.check_text(v_name, true);
  if not private.take_rate(me, 'team_create', 3, interval '1 day') then
    raise exception 'rate_limited';
  end if;
  if (select count(*) from public.teams x where x.owner_id = me) >= 5
     or (select count(*) from public.team_members m where m.user_id = me) >= 20 then
    raise exception 'too_many_teams';
  end if;
  loop
    tries := tries + 1;
    v_code := private.new_invite_code();
    begin
      insert into public.teams (name, owner_id, invite_code) values (v_name, me, v_code)
      returning id into v_id;
      exit;
    exception when unique_violation then
      if tries >= 20 then
        raise;
      end if;
    end;
  end loop;
  insert into public.team_members (team_id, user_id) values (v_id, me);
  return query select v_id, v_code;
end;
$$;
revoke all on function public.create_team(text) from public, anon, authenticated;

-- 초대 코드로 들어가기. 게이트 말고는 예외 없이 상태로 돌려줌 (틀린 코드도 횟수에 들어감)
create or replace function public.join_team(p_code text)
returns jsonb
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_writer();
  v_code text;
  t public.teams%rowtype;
begin
  if not private.take_rate(me, 'team_join', 10, interval '1 hour') then
    return jsonb_build_object('status', 'rate_limited', 'team_id', null, 'team_name', null);
  end if;
  v_code := regexp_replace(upper(coalesce(p_code, '')), '[^A-Z0-9]', '', 'g');
  if v_code !~ '^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{8}$' then
    return jsonb_build_object('status', 'invalid', 'team_id', null, 'team_name', null);
  end if;
  select * into t from public.teams x where x.invite_code = v_code for update;
  if not found then
    return jsonb_build_object('status', 'invalid', 'team_id', null, 'team_name', null);
  end if;
  -- 팀장이 나를 차단했으면 없는 코드와 똑같이 (차단 사실을 알리지 않음)
  if exists (select 1 from public.blocks k where k.blocker_id = t.owner_id and k.blocked_id = me) then
    return jsonb_build_object('status', 'invalid', 'team_id', null, 'team_name', null);
  end if;
  if exists (select 1 from public.team_members m where m.team_id = t.id and m.user_id = me) then
    return jsonb_build_object('status', 'already', 'team_id', t.id, 'team_name', t.name);
  end if;
  if (select count(*) from public.team_members m where m.user_id = me) >= 20 then
    return jsonb_build_object('status', 'too_many_teams', 'team_id', null, 'team_name', null);
  end if;
  if (select count(*) from public.team_members m where m.team_id = t.id) >= 50 then
    return jsonb_build_object('status', 'full', 'team_id', null, 'team_name', null);
  end if;
  insert into public.team_members (team_id, user_id) values (t.id, me);
  return jsonb_build_object('status', 'joined', 'team_id', t.id, 'team_name', t.name);
end;
$$;
revoke all on function public.join_team(text) from public, anon, authenticated;

-- 팀 나가기 (팀장이면 먼저 넘김, 혼자면 팀 삭제)
create or replace function public.leave_team(p_team_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  t public.teams%rowtype;
begin
  select * into t from public.teams x where x.id = p_team_id for update;
  if not found or not exists (select 1 from public.team_members m
                              where m.team_id = p_team_id and m.user_id = me) then
    raise exception 'not_team_member';
  end if;
  if t.owner_id = me then
    perform private.hand_over_team(p_team_id, me);
  end if;
  delete from public.team_members m where m.team_id = p_team_id and m.user_id = me;
end;
$$;
revoke all on function public.leave_team(uuid) from public, anon, authenticated;

-- 팀원 내보내기 (팀장만). 내보내면 초대 코드도 새로 바꿈 → 내보낸 사람이 아는 코드로 다시 못 들어옴
create or replace function public.remove_team_member(p_team_id uuid, p_user_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  t public.teams%rowtype;
  tries int := 0;
begin
  select * into t from public.teams x where x.id = p_team_id for update;
  if not found or t.owner_id <> me then
    raise exception 'not_team_owner';
  end if;
  if p_user_id is null or p_user_id = me then
    raise exception 'invalid_input';
  end if;
  delete from public.team_members m where m.team_id = p_team_id and m.user_id = p_user_id;
  if not found then
    return;
  end if;
  loop
    tries := tries + 1;
    begin
      update public.teams x set invite_code = private.new_invite_code() where x.id = p_team_id;
      exit;
    exception when unique_violation then
      if tries >= 20 then
        raise;
      end if;
    end;
  end loop;
end;
$$;
revoke all on function public.remove_team_member(uuid, uuid) from public, anon, authenticated;

-- 초대 코드 새로 만들기 (팀장만)
create or replace function public.rotate_team_code(p_team_id uuid)
returns text
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  t public.teams%rowtype;
  v_code text;
  tries int := 0;
begin
  select * into t from public.teams x where x.id = p_team_id for update;
  if not found or t.owner_id <> me then
    raise exception 'not_team_owner';
  end if;
  loop
    tries := tries + 1;
    v_code := private.new_invite_code();
    begin
      update public.teams x set invite_code = v_code where x.id = p_team_id;
      exit;
    exception when unique_violation then
      if tries >= 20 then
        raise;
      end if;
    end;
  end loop;
  return v_code;
end;
$$;
revoke all on function public.rotate_team_code(uuid) from public, anon, authenticated;

-- 팀 지우기 (팀장만). 팀 글은 FK 로 team_id 가 null → 쓴 사람만 봄
create or replace function public.delete_team(p_team_id uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
  t public.teams%rowtype;
begin
  select * into t from public.teams x where x.id = p_team_id for update;
  if not found or t.owner_id <> me then
    raise exception 'not_team_owner';
  end if;
  delete from public.teams x where x.id = p_team_id;
end;
$$;
revoke all on function public.delete_team(uuid) from public, anon, authenticated;

-- 내 팀 목록 (초대 코드는 팀장에게만). 인원은 활동 중인 사람 + 나
create or replace function public.list_my_teams()
returns table (team_id uuid, name text, role text, member_count int, invite_code text, joined_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_user();
begin
  return query
  select t.id, t.name,
         case when t.owner_id = me then 'owner' else 'member' end,
         (select count(*)::int from public.team_members m2
          where m2.team_id = t.id and (m2.user_id = me or private.is_active(m2.user_id))),
         case when t.owner_id = me then t.invite_code end,
         m.joined_at
  from public.team_members m
  join public.teams t on t.id = m.team_id
  where m.user_id = me
  order by m.joined_at, t.id;
end;
$$;
revoke all on function public.list_my_teams() from public, anon, authenticated;

-- 팀원 목록 (팀원만 볼 수 있음, 차단 관계 제외, 정지·동의 철회된 사람 제외(나는 늘 보임))
--   팀장은 자기가 차단한 팀원도 봄 (내보낼 수 있게). 팀장을 차단한 팀원은 팀장에게도 안 보임 (차단 사실을 알리지 않음)
create or replace function public.list_team_members(p_team_id uuid)
returns table (user_id uuid, nickname text, instrument text, role text, joined_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_user();
begin
  if not private.in_team(me, p_team_id) then
    raise exception 'not_team_member';
  end if;
  return query
  select m.user_id, pr.nickname, pr.instrument,
         case when t.owner_id = m.user_id then 'owner' else 'member' end,
         m.joined_at
  from public.team_members m
  join public.teams t on t.id = m.team_id
  left join public.profiles pr on pr.id = m.user_id
  where m.team_id = p_team_id
    and not exists (select 1 from public.blocks k where k.blocker_id = m.user_id and k.blocked_id = me)
    and (t.owner_id = me
         or not exists (select 1 from public.blocks k where k.blocker_id = me and k.blocked_id = m.user_id))
    and (m.user_id = me or private.is_active(m.user_id))
  order by m.joined_at, m.user_id;
end;
$$;
revoke all on function public.list_team_members(uuid) from public, anon, authenticated;

-- ⑧ 안전: 차단·신고

-- 차단: 친구·양방향 요청·내가 그 사람 글에 남긴 반응을 지움 (팀 소속은 그대로). 상대에게 알리지 않음
create or replace function public.block_user(p_user uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  if p_user is null or p_user = me then
    raise exception 'invalid_input';
  end if;
  if not private.take_rate(me, 'block', 30, interval '1 day') then
    raise exception 'rate_limited';
  end if;
  perform private.lock_pair(me, p_user);
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'not_found';
  end if;
  insert into public.blocks (blocker_id, blocked_id) values (me, p_user) on conflict do nothing;
  delete from public.friendships f where f.user_a = least(me, p_user) and f.user_b = greatest(me, p_user);
  delete from public.friend_requests r
  where (r.from_id = me and r.to_id = p_user) or (r.from_id = p_user and r.to_id = me);
  -- 내가 그 사람 글에 남긴 반응만 지움. 그 사람이 내 글에 남긴 반응은 그대로 둠
  --   (지우면 차단→내 글 통계→차단 풀기로 누가 싫어요를 눌렀는지 알아낼 수 있어서). 새 반응은 서로 못 남김(reactions_guard)
  delete from public.reactions r
  where r.user_id = me and r.post_author_id = p_user;
end;
$$;
revoke all on function public.block_user(uuid) from public, anon, authenticated;

create or replace function public.unblock_user(p_user uuid)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_user();
begin
  delete from public.blocks k where k.blocker_id = me and k.blocked_id = p_user;
end;
$$;
revoke all on function public.unblock_user(uuid) from public, anon, authenticated;

create or replace function public.list_blocked()
returns table (user_id uuid, nickname text, blocked_at timestamptz)
language plpgsql stable security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  me uuid := private.require_user();
begin
  return query
  select k.blocked_id, pr.nickname, k.created_at
  from public.blocks k
  left join public.profiles pr on pr.id = k.blocked_id
  where k.blocker_id = me
  order by k.created_at desc, k.blocked_id;
end;
$$;
revoke all on function public.list_blocked() from public, anon, authenticated;

-- 글 신고: 서로 다른 신고자 수가 기준(3) 이상이면 자동 숨김. 만 14세 미만 글은 '어린이 안전' 1번에 숨김
create or replace function public.report_post(p_post_id uuid, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_reader();
  p public.posts%rowtype;
  reporters int;
  instant boolean := false;
begin
  if p_reason is null or p_reason not in ('spam', 'abuse', 'hate', 'sexual', 'violence',
                                          'privacy', 'copyright', 'child_safety', 'other') then
    raise exception 'invalid_input';
  end if;
  if not private.take_rate(me, 'report', 20, interval '1 day') then
    raise exception 'rate_limited';
  end if;
  -- 글쓴이의 auth.users 줄을 글 줄보다 먼저 KEY SHARE (글쓴이 탈퇴와 순서를 맞춰 교착 방지)
  perform 1 from public.posts x join auth.users u on u.id = x.author_id
  where x.id = p_post_id for key share of u;
  select * into p from public.posts x where x.id = p_post_id for update;
  if not found then
    raise exception 'not_found';
  end if;
  if p.author_id = me then
    raise exception 'own_post';
  end if;
  if exists (select 1 from public.reports r where r.reporter_id = me and r.post_id = p.id) then
    return;                         -- 이미 신고함: 두 번 세지 않음
  end if;
  if not private.can_view_post_as(p, me) then
    raise exception 'not_found';
  end if;
  -- 어린이 안전 + 글쓴이가 만 14세 미만: 이 신고자가 7일 안에 이 글쓴이를 어린이 안전으로 처음 신고할 때만 바로 숨김
  --   (한 사람이 아이 글을 하나씩 다 숨기지 못하게. 그 밖에는 보통 규칙: 서로 다른 신고자 수)
  --   이번 신고를 넣기 전에 셈 (사람 신고도 셈)
  if p.hidden_at is null and not p.review_locked
     and p_reason = 'child_safety' and private.is_minor(p.author_id) then
    instant := not exists (select 1 from public.reports r
                           where r.reporter_id = me and r.target_user_id = p.author_id
                             and r.reason = 'child_safety' and r.post_id is distinct from p.id
                             and r.created_at > now() - interval '7 days');
  end if;
  insert into public.reports (kind, reporter_id, post_id, post_title, target_user_id, target_nickname, reason)
  values ('post', me, p.id, p.title, p.author_id,
          (select pr.nickname from public.profiles pr where pr.id = p.author_id), p_reason)
  on conflict do nothing;
  if p.hidden_at is null and not p.review_locked then
    select count(distinct r.reporter_id) into reporters
    from public.reports r where r.post_id = p.id and r.status = 'open';
    if reporters >= coalesce(private.setting('report_hide_threshold')::int, 3) or instant then
      update public.posts x set hidden_at = now(), hidden_reason = 'reports' where x.id = p.id;
    end if;
  end if;
end;
$$;
revoke all on function public.report_post(uuid, text) from public, anon, authenticated;

-- 사람(닉네임) 신고: 내가 이 사람에게 연 신고가 이미 있으면 그냥 끝
create or replace function public.report_user(p_user uuid, p_reason text)
returns void
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  me uuid := private.require_reader();
begin
  if p_reason is null or p_reason not in ('spam', 'abuse', 'hate', 'sexual', 'violence',
                                          'privacy', 'copyright', 'child_safety', 'other') then
    raise exception 'invalid_input';
  end if;
  if not private.take_rate(me, 'report', 20, interval '1 day') then
    raise exception 'rate_limited';
  end if;
  if p_user is null or p_user = me then
    raise exception 'invalid_input';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception 'not_found';
  end if;
  if exists (select 1 from public.reports r
             where r.kind = 'user' and r.reporter_id = me and r.target_user_id = p_user and r.status = 'open') then
    return;
  end if;
  insert into public.reports (kind, reporter_id, target_user_id, target_nickname, reason)
  values ('user', me, p_user, (select pr.nickname from public.profiles pr where pr.id = p_user), p_reason);
end;
$$;
revoke all on function public.report_user(uuid, text) from public, anon, authenticated;

-- ⑨ 이 파일 서버 함수의 실행 권한 (위에서 함수마다 권한을 뺐으니, 이 파일만 다시 실행해도 앱이 멈추지 않게 다시 줌)
--    전체 허용 목록 정리는 파일 300 끝에서 한 번 더
grant execute on function
  public.create_post(text, text, text, jsonb, text, date, text, uuid, text, int, boolean),
  public.finish_post(uuid),
  public.my_post_for_goal(text),
  public.update_post_audience(uuid, text, uuid),
  public.delete_post(uuid),
  public.my_orphan_files(),
  public.get_feed(text, uuid, text, uuid, int),
  public.my_post_stats(uuid[]),
  public.set_reaction(uuid, text),
  public.my_reaction_stats(),
  public.send_friend_request(text),
  public.respond_friend_request(uuid, boolean),
  public.cancel_friend_request(uuid),
  public.remove_friend(uuid),
  public.list_friends(),
  public.create_team(text),
  public.join_team(text),
  public.leave_team(uuid),
  public.remove_team_member(uuid, uuid),
  public.rotate_team_code(uuid),
  public.delete_team(uuid),
  public.list_my_teams(),
  public.list_team_members(uuid),
  public.block_user(uuid),
  public.unblock_user(uuid),
  public.list_blocked(),
  public.report_post(uuid, text),
  public.report_user(uuid, text)
to authenticated;
-- 저장소 정책이 부르는 private 함수 2개 (정책은 부르는 사람 권한으로 실행돼서 필요)
grant execute on function private.can_view_audio(text), private.can_attach_audio(text) to authenticated;
