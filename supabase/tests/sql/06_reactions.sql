-- 06 좋아요·싫어요: 좋아요 10개마다 싫어요 1번, 같은 글쓴이 7일 2번, 안 보이는 글은 not_found
begin;
select test.admin();
select test.member(n) from unnest(array['ra', 'rb', 'rc', 'rd', 'rx', 'ry']) n;
-- rb 의 public 글 40개 (좋아요 받을 글)
create temp table rb_posts on commit drop as
select row_number() over () as n, test.ready_post('rb') as id from generate_series(1, 40);
grant select on rb_posts to authenticated;
-- rd 의 public 글 3개 (싫어요 받을 글)
create temp table rd_posts on commit drop as
select row_number() over () as n, test.ready_post('rd') as id from generate_series(1, 3);
grant select on rd_posts to authenticated;

-- 1) 내 글 → own_post, 없는 글·틀린 종류
select test.ready_post('ra') as p \gset own_
select test.login('ra');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'own_p'), 'own_post', '내 글 좋아요');
select test.throws(format($$select public.set_reaction(%L, 'dislike')$$, :'own_p'), 'own_post', '내 글 싫어요');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, gen_random_uuid()), 'not_found', '없는 글');
select test.throws(format($$select public.set_reaction(%L, 'love')$$, (select id from rb_posts where n = 1)),
                   'invalid_input', '틀린 종류');

-- 2) 좋아요 9개 → 싫어요 dislike_not_allowed
select public.set_reaction(id, 'like') from rb_posts where n <= 9;
select test.throws(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rd_posts where n = 1)),
                   'dislike_not_allowed', '좋아요 9개에 싫어요');
-- 10번째 좋아요를 싫어요로 바꾸기 → 그 글을 빼면 좋아요 9개라 안 됨
select public.set_reaction((select id from rb_posts where n = 10), 'like');
select test.throws(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rb_posts where n = 10)),
                   'dislike_not_allowed', '10번째 좋아요를 싫어요로');
select test.eq(public.my_reaction_stats(), '{"likes_given": 10, "dislikes_used": 0}'::jsonb, '바꾸기 실패 뒤 그대로');
-- 좋아요 10개 → 싫어요 1번 됨, 두 번째는 안 됨
select test.eq(public.set_reaction((select id from rd_posts where n = 1), 'dislike'),
               '{"like_count": 0, "my_reaction": "dislike", "likes_given": 10, "dislikes_used": 1}'::jsonb,
               'set_reaction 반환 모양 (싫어요)');
select test.throws(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rd_posts where n = 2)),
                   'dislike_not_allowed', '두 번째 싫어요');
-- 같은 종류 다시 누르기 → 변화 없음 (시각도 그대로)
select test.admin();
select updated_at as before_upd from public.reactions where user_id = test.uid('ra') and post_id = (select id from rd_posts where n = 1) \gset
select test.login('ra');
select test.eq(public.set_reaction((select id from rd_posts where n = 1), 'dislike'),
               '{"like_count": 0, "my_reaction": "dislike", "likes_given": 10, "dislikes_used": 1}'::jsonb, '같은 싫어요 다시');
select test.eq(public.set_reaction((select id from rb_posts where n = 1), 'like') -> 'my_reaction', '"like"'::jsonb, '같은 좋아요 다시');
select test.admin();
select test.eq((select updated_at from public.reactions where user_id = test.uid('ra') and post_id = (select id from rd_posts where n = 1)),
               :'before_upd'::timestamptz, '같은 종류는 줄이 안 바뀜');
select test.eq((select count(*)::int from public.reactions where user_id = test.uid('ra')), 11, '반응 11줄');

-- 3) 늘리기 막기: 좋아요 10 취소(적자) → 다시 10 → 새 싫어요 거절
select test.login('ra');
select test.eq(public.set_reaction(id, null) -> 'my_reaction', 'null'::jsonb, '적자 상태에서 좋아요 취소: ' || n) from rb_posts where n <= 10;
select test.eq(public.my_reaction_stats(), '{"likes_given": 0, "dislikes_used": 1}'::jsonb, '적자 상태');
select test.eq(public.set_reaction((select id from rb_posts where n = 11), 'like'),
               '{"like_count": 1, "my_reaction": "like", "likes_given": 1, "dislikes_used": 1}'::jsonb,
               'set_reaction 반환 모양 (좋아요)');
select public.set_reaction(id, 'like') from rb_posts where n between 12 and 20;
select test.throws(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rd_posts where n = 2)),
                   'dislike_not_allowed', '늘리기(10 취소 → 10 다시 → 새 싫어요)');
-- 싫어요 취소도 됨 → 그러면 다시 1번 가능
select public.set_reaction((select id from rd_posts where n = 1), null);
select test.no_error(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rd_posts where n = 2)),
                     '싫어요 취소 뒤 다시');
-- 싫어요를 좋아요로 바꾸는 건 언제나 됨
select test.eq(public.set_reaction((select id from rd_posts where n = 2), 'like') -> 'my_reaction', '"like"'::jsonb, '싫어요 → 좋아요');

-- 4) 관리자 직접 insert·update 로도 예산을 못 깸 (트리거)
select test.admin();
select test.throws(format($$insert into public.reactions (post_id, user_id, post_author_id, kind) values (%L, %L, %L, 'dislike')$$,
                          (select id from rd_posts where n = 3), test.uid('rc'), test.uid('rd')),
                   'dislike_not_allowed', '관리자 insert 싫어요 (좋아요 0)');
select test.throws(format($$insert into public.reactions (post_id, user_id, post_author_id, kind) values (%L, %L, %L, 'like')$$,
                          :'own_p', test.uid('ra'), test.uid('rb')),
                   'own_post', '관리자 insert 내 글 (post_author_id 를 속여도)');
insert into public.reactions (post_id, user_id, post_author_id, kind)
values ((select id from rb_posts where n = 1), test.uid('rc'), test.uid('zzz'), 'like');
select test.eq((select post_author_id from public.reactions where user_id = test.uid('rc')), test.uid('rb'),
               '트리거가 post_author_id 를 채움');
select test.throws(format($$update public.reactions set kind = 'dislike' where user_id = %L$$, test.uid('rc')),
                   'dislike_not_allowed', '관리자 update 싫어요');
select test.throws(format($$update public.reactions set post_id = %L where user_id = %L$$, (select id from rb_posts where n = 2), test.uid('rc')),
                   'invalid_input', '관리자 update 글 바꾸기');
select test.throws(format($$insert into public.reactions (post_id, user_id, post_author_id, kind) values (%L, %L, %L, 'like')$$,
                          (select id from rb_posts where n = 1), test.uid('nobody'), test.uid('rb')),
                   'not_registered', '가입 안 한 사용자 반응 (관리자 insert)');

-- 5) 같은 글쓴이에게 7일 안 세 번째 싫어요 → dislike_author_limit (좋아요 30개로 예산 3)
select test.login('rc');
select public.set_reaction(id, 'like') from rb_posts where n between 2 and 30;   -- n=1 은 위에서 관리자가 넣음
select test.eq((public.my_reaction_stats() ->> 'likes_given')::int, 30, '좋아요 30');
select public.set_reaction(id, 'dislike') from rd_posts where n <= 2;
select test.throws(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rd_posts where n = 3)),
                   'dislike_author_limit', '같은 글쓴이 세 번째 싫어요');
-- 7일이 지난 싫어요는 안 셈
select test.admin();
set local session_replication_role = replica;   -- 시각만 옮기려고 잠깐 트리거 끔 (트리거는 updated_at 을 now() 로 바꿈)
update public.reactions set updated_at = now() - interval '8 days'
where user_id = test.uid('rc') and post_id = (select id from rd_posts where n = 1);
set local session_replication_role = origin;
select test.login('rc');
select test.no_error(format($$select public.set_reaction(%L, 'dislike')$$, (select id from rd_posts where n = 3)),
                     '7일 지난 싫어요는 안 셈');

-- 6) 안 보이는·업로드 중·숨김·차단·정지된 글쓴이·없는 글 → not_found (좋아요도)
select test.ready_post('rx', 'friends') as p \gset fr_
select test.ready_post('rx', 'public') as p \gset hid_
update public.posts set hidden_at = now(), hidden_reason = 'moderator' where id = :'hid_p';
select test.ready_post('rx', 'public') as p \gset upl_
update public.posts set status = 'uploading', published_at = null, audio_mime = null, audio_bytes = null where id = :'upl_p';
select test.ready_post('ry', 'public') as p \gset blk_
select test.ready_post('rd', 'public') as p \gset sus_
update private.member_status set suspended_until = now() + interval '1 day' where user_id = test.uid('rd');
select test.login('ry');
select public.block_user(test.uid('ra'));
select test.login('ra');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'fr_p'), 'not_found', '친구 아닌 friends 글');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'hid_p'), 'not_found', '숨김 글');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'upl_p'), 'not_found', '업로드 중 글');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'blk_p'), 'not_found', '나를 차단한 사람 글');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'sus_p'), 'not_found', '정지된 글쓴이 글');
-- 싫어요를 눌러 둔 글이 안 보이게 되면: like_count 는 0, 지우기는 됨
select test.eq((public.set_reaction((select id from rd_posts where n = 2), null)) -> 'like_count', '0'::jsonb,
               '안 보이는 글 반응 지우기: like_count 0');
select test.admin();
update private.member_status set suspended_until = null where user_id = test.uid('rd');
-- 가입 안 한 사람 / 반응 줄을 직접 못 만짐
select test.user('rnew');
select test.login('rnew');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, (select id from rb_posts where n = 1)),
                   'not_registered', '미가입자 좋아요');
select test.login('ra');
select test.throws($$delete from public.reactions$$, '42501', '반응 직접 지우기');

-- 7) 차단당한 사람은 차단한 사람 글에 새 반응을 못 남김 (6번에서 ry 가 ra 를 차단. 차단이 지우는 반응은 07·14 에서)
select test.admin();
select test.ok(not exists (select 1 from public.reactions where user_id = test.uid('ra') and post_author_id = test.uid('ry')), '차단 뒤 반응 없음');
rollback;
