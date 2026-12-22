-- 14 검토 고침 (나): 녹음 바꾸기(옛 글은 새 글이 공개될 때 지움), 목표로 내 글 찾기, 약관·동의서 버전 목록,
--    만료 토큰 바로 지우기, 어린이 안전 신고 한 사람 한 번, 차단은 내 반응만 지움, 닉네임 전화번호,
--    신고당한 사람이 탈퇴해도 신고 기록 남김
begin;
select test.admin();

-- 1) 녹음 바꾸기 (REPL-1)
--    표·함수 모양: 목표 하나에 ready 하나 + 올리는 중 초안 하나, 예전 10개 인자 create_post 없음, finish_post 는 text
select test.ok(to_regprocedure('public.create_post(text,text,text,jsonb,text,date,text,uuid,text,integer)') is null,
               '예전 10개 인자 create_post 없음');
select test.eq(pg_get_function_result('public.finish_post(uuid)'::regprocedure), 'text', 'finish_post 는 text 를 돌려줌');
select test.ok(not exists (select 1 from pg_constraint c where c.conrelid = 'public.posts'::regclass and c.contype = 'u'
                             and pg_get_constraintdef(c.oid) like '%client_goal_id%'),
               'posts 에 (글쓴이, 목표) unique 제약 없음');
select test.eq((select string_agg(indexname, ',' order by indexname) from pg_indexes
                where schemaname = 'public' and tablename = 'posts' and indexname like 'posts_goal_%'
                  and indexdef like 'CREATE UNIQUE INDEX%'), 'posts_goal_ready,posts_goal_uploading', '목표별 부분 unique 색인 2개');

select test.member(n) from unnest(array['ra', 'rf', 'rr']) n;
select test.befriend('ra', 'rf');
select test.befriend('ra', 'rr');
select test.post('ra', 'friends') as p \gset old_
select client_goal_id as goal, audio_path as old_path from public.posts where id = :'old_p' \gset
select test.login('rf');
select public.set_reaction(:'old_p', 'like');
select test.login('rr');
select public.report_post(:'old_p', 'spam');
select test.login('ra');
select test.reset_rates();
select test.login('ra');
--    바꾸기가 아니면 그대로 already_shared
select test.throws(format($$select public.create_post(%L, '새 제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20)$$, :'goal'),
                   'already_shared', '바꾸기 아님 → already_shared');
select test.throws(format($$select public.create_post(%L, '새 제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, false)$$, :'goal'),
                   'already_shared', 'p_replace=false → already_shared');
--    바꾸기: 옛 글 옆에 초안. 옛 글은 그대로 보임
select post_id as d1, audio_path as d1_path
from public.create_post(:'goal', '새 제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true) \gset
select test.admin();
select test.eq((select status || ':' || replaces_post_id::text from public.posts where id = :'d1'), 'uploading:' || :'old_p', '바꾸기 초안');
select test.eq((select status from public.posts where id = :'old_p'), 'ready', '옛 글은 ready 그대로');
select test.login('rf');
select test.ok(test.feed_has(:'old_p'), '끝나기 전엔 친구에게 옛 글이 보임');
select test.ok(not test.feed_has(:'d1'), '초안은 안 보임');
select test.login('ra');
select test.eq((select post_id || ':' || status from public.my_post_for_goal(:'goal')), :'old_p' || ':ready',
               'my_post_for_goal 은 ready 글을 먼저');
--    끝내기 전에 다시 바꾸기: 같은 파일 형식이면 같은 초안을 다시 씀(횟수 안 씀), 다르면 새 초안
select test.eq((select post_id from public.create_post(:'goal', '또 새 제목', '곡', '{}', '드럼', current_date,
                                                      'friends', null, 'm4a', 30, true)), :'d1'::uuid,
               '같은 형식 다시 바꾸기 → 같은 초안');
select test.admin();
select test.eq((select title || ':' || replaces_post_id::text from public.posts where id = :'d1'), '또 새 제목:' || :'old_p',
               '초안 내용은 새 값, 옛 글 표시는 그대로');
select test.eq((select count(*)::int from private.rate_events where user_id = test.uid('ra') and action = 'post'), 1,
               '초안 다시 쓰기는 횟수 안 씀');
select test.login('ra');
select post_id as d2, audio_path as d2_path
from public.create_post(:'goal', '웹 녹음', '곡', '{}', '드럼', current_date, 'friends', null, 'webm', 30, true) \gset
select test.admin();
select test.ok(:'d2' <> :'d1', '다른 형식 → 새 초안');
select test.eq((select string_agg(status, ',' order by status) from public.posts
                where author_id = test.uid('ra') and client_goal_id = :'goal'), 'ready,uploading', '목표엔 ready 1 + 초안 1');
select test.ok(not exists (select 1 from public.posts where id = :'d1'), '앞 초안은 지워짐');
--    파일이 없으면 끝내기 실패 → 옛 글 그대로
select test.login('ra');
select test.throws(format('select public.finish_post(%L)', :'d2'), 'upload_missing', '파일 없이 끝내기');
select test.admin();
select test.eq((select status from public.posts where id = :'old_p'), 'ready', '끝내기 실패 → 옛 글 그대로');
--    파일 올리고 끝내기: 옛 글을 지우고 옛 경로를 돌려줌. 옛 글 반응은 사라지고 신고 기록은 제목과 남음
select test.login('ra');
select storage_mock.upload('recordings', :'d2_path', 'audio/webm', 3000);
select test.eq(public.finish_post(:'d2'), :'old_path', 'finish_post 가 옛 녹음 경로를 돌려줌');
select test.admin();
select test.ok(not exists (select 1 from public.posts where id = :'old_p'), '옛 글 지워짐');
select test.eq((select status || ':' || coalesce(replaces_post_id::text, '-') from public.posts where id = :'d2'), 'ready:-', '새 글 ready');
select test.ok(not exists (select 1 from public.reactions where post_id = :'old_p'), '옛 글 반응 사라짐');
select test.eq((select count(*)::int from public.reports where reporter_id = test.uid('rr') and post_id is null
                and post_title = '오늘의 연습'), 1, '옛 글 신고 기록은 남음 (제목)');
select test.login('rf');
select test.ok(test.feed_has(:'d2'), '친구에게 새 글이 보임');
select test.login('ra');
select test.eq(public.finish_post(:'d2'), null::text, '두 번째 finish_post 는 null');
select test.eq((select post_id || ':' || status from public.my_post_for_goal(:'goal')), :'d2' || ':ready', 'my_post_for_goal 은 새 글');
--    ready 가 없는데 바꾸기 → 그냥 새 글 (옛 글 표시 없음). 끝내면 null
select post_id as d3, audio_path as d3_path
from public.create_post('fresh-goal', '처음', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true) \gset
select test.eq((select post_id || ':' || status from public.my_post_for_goal('fresh-goal')), :'d3' || ':uploading',
               'ready 가 없으면 초안을 돌려줌');
select storage_mock.upload('recordings', :'d3_path', 'audio/mp4', 3000);
select test.eq(public.finish_post(:'d3'), null::text, '바꿀 글이 없으면 null');
--    끝내기 전에 옛 글을 지우면(나눔 그만하기) 바꾸기 초안도 같이 지워짐 → 그만뒀는데 새 글이 공개되는 일이 없음
select * from public.create_post('fresh-goal', '바꿈', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true) \gset d4_
select storage_mock.upload('recordings', :'d4_audio_path', 'audio/mp4', 3000);
select test.eq(public.delete_post(:'d3'), :'d3_path', '옛 글 지우기');
select test.throws(format('select public.finish_post(%L)', :'d4_post_id'), 'not_found', '그만둔 뒤에는 바꾸기를 끝낼 수 없음');
select test.eq((select count(*)::int from public.my_post_for_goal('fresh-goal')), 0, '그 목표의 글이 하나도 없음');
select test.eq((select count(*)::int from public.my_orphan_files() x where x = :'d4_audio_path'), 1, '초안의 파일은 앱이 지울 목록에 나옴');
--    거꾸로 초안만 지우면 나눈 글은 그대로
select * from public.create_post('fresh-goal', '또', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true) \gset d5_
select storage_mock.upload('recordings', :'d5_audio_path', 'audio/mp4', 3000);
select public.finish_post(:'d5_post_id');
select * from public.create_post('fresh-goal', '또또', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true) \gset d6_
select public.delete_post(:'d6_post_id');
select test.eq((select post_id || ':' || status from public.my_post_for_goal('fresh-goal')), :'d5_post_id' || ':ready', '초안만 지우면 나눈 글은 그대로');
--    옛 글이 먼저 없어졌어도(운영자가 지움) 새 글은 공개됨 (null)
select * from public.create_post('fresh-goal', '바꿈', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true) \gset d4_
select storage_mock.upload('recordings', :'d4_audio_path', 'audio/mp4', 3000);
select test.admin();
delete from public.posts where id = :'d5_post_id';
select test.login('ra');
select test.eq(public.finish_post(:'d4_post_id'), null::text, '옛 글이 먼저 지워졌으면 null');
select test.admin();
select test.eq((select status from public.posts where id = :'d4_post_id'), 'ready', '새 글은 공개');
--    ready 글에 바꾸기 표시를 붙일 수 없음
select test.throws(format($$update public.posts set replaces_post_id = %L where id = %L$$, :'d2', :'d4_post_id'),
                   '23514', 'ready 글엔 replaces_post_id 없음');

--    하루 10개를 다 쓴 날 바꾸기 → rate_limited, 옛 글 그대로, 초안 없음
select test.member('rb');
select test.post('rb', 'friends') as p \gset rb_
select client_goal_id as rb_goal from public.posts where id = :'rb_p' \gset
insert into private.rate_events (user_id, action, at) select test.uid('rb'), 'post', now() from generate_series(1, 10);
select test.login('rb');
select test.throws(format($$select public.create_post(%L, '새', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true)$$, :'rb_goal'),
                   'rate_limited', '바꾸기도 하루 10개');
select test.admin();
select test.eq((select string_agg(status, ',') from public.posts where author_id = test.uid('rb')), 'ready', 'rate_limited → 옛 글만 남음');
--    나간 팀으로 바꾸기 → not_team_member, 옛 글 그대로
select test.member(n) from unnest(array['rc', 'rco']) n;
select test.team('rco', array['rc']) as t \gset rct_
select test.post('rc', 'team', :'rct_t') as p \gset rc_
select client_goal_id as rc_goal from public.posts where id = :'rc_p' \gset
delete from public.team_members where team_id = :'rct_t' and user_id = test.uid('rc');
select test.login('rc');
select test.throws(format($$select public.create_post(%L, '새', '곡', '{}', '드럼', current_date, 'team', %L, 'm4a', 20, true)$$,
                          :'rc_goal', :'rct_t'), 'not_team_member', '나간 팀으로 바꾸기');
select test.admin();
select test.eq((select string_agg(status || ':' || visibility, ',') from public.posts where author_id = test.uid('rc')), 'ready:team',
               'not_team_member → 옛 글 그대로');
--    글 200개: 새 목표는 too_many_posts, 바꾸기는 됨 (바꿀 글은 세지 않음)
select test.member('rd');
select count(test.ready_post('rd', 'friends')) from generate_series(1, 200);
select client_goal_id as rd_goal from public.posts where author_id = test.uid('rd') limit 1 \gset
select test.login('rd');
select test.throws($$select public.create_post('rd-new', '새', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20)$$,
                   'too_many_posts', '200개면 새 글 막힘');
select test.no_error(format($$select public.create_post(%L, '바꿈', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 20, true)$$, :'rd_goal'),
                     '200개여도 바꾸기는 됨');
select test.no_error(format($$select public.create_post(%L, '바꿈', '곡', '{}', '드럼', current_date, 'friends', null, 'webm', 20, true)$$, :'rd_goal'),
                     '200개 + 초안이어도 다른 형식으로 다시 바꾸기 됨');

-- 2) 목표로 내 글 찾기 (ACCT-1): 남의 목표·이상한 id → 0줄, 가입 전에도 에러 없이 0줄, 로그인 안 하면 실행 불가
select test.login('rf');
select test.eq((select count(*)::int from public.my_post_for_goal(:'goal')), 0, '남의 목표 → 0줄');
select test.eq((select count(*)::int from public.my_post_for_goal(null)), 0, 'null → 0줄');
select test.eq((select count(*)::int from public.my_post_for_goal('bad goal!')), 0, '이상한 id → 0줄');
select test.user('rnew');
select test.login('rnew');
select test.eq((select count(*)::int from public.my_post_for_goal('x')), 0, '가입 전 → 0줄');
select test.anon();
select test.throws($$select * from public.my_post_for_goal('x')$$, '42501', 'anon 은 my_post_for_goal 못 부름');
select test.admin();
select test.eq((select string_agg(visibility || ':' || coalesce(team_id::text, '-'), ',') from public.posts where id = :'rc_p'),
               'team:' || :'rct_t', '(대조) 팀 글');
select test.login('rc');
select test.eq((select visibility || ':' || team_id::text from public.my_post_for_goal(:'rc_goal')), 'team:' || :'rct_t',
               'my_post_for_goal 은 범위·팀도 돌려줌');

-- 3) 약관·동의서 버전 목록 (TERMS-1)
select test.member('t1');                        -- 1.1 로 가입
select test.admin();
update private.settings set value = '1.2' where key = 'terms_version';
insert into private.settings (key, value) values ('terms_versions_accepted', '1.1, 1.2');
select test.login('t1');
select test.eq((public.my_sharing_status() ->> 'terms_ok')::boolean, true, '목록에 있으면 1.1 회원도 terms_ok');
select test.eq(public.my_sharing_status() ->> 'current_terms', '1.2', 'current_terms 는 가장 새 버전');
select test.no_error($$select public.get_feed('all')$$, '목록에 있으면 읽기 됨');
select test.no_error($$select public.create_team('약관팀')$$, '목록에 있으면 쓰기 됨');
select test.admin();
select test.ok(private.can_read(test.uid('t1')), 'can_read 도 목록을 따름');
select test.login('t1');
select test.no_error($$select public.accept_terms('1.1')$$, '목록에 있는 옛 버전으로 동의 됨');
select test.throws($$select public.accept_terms('1.3')$$, 'app_outdated', '목록에 없는 버전');
select test.throws($$select public.accept_terms(' ')$$, 'app_outdated', '빈 버전');
select test.user('t2');
select test.login('t2');
select test.no_error($$select public.register_member('1.1')$$, '목록에 있는 옛 버전으로 가입');
select test.user('t3');
select test.login('t3');
select test.no_error($$select public.register_member('1.2')$$, '새 버전으로 가입');
--    목록에서 1.1 을 빼면: 1.1 회원은 다시 동의해야 하고, 옛 앱(1.1)은 app_outdated
select test.admin();
update private.settings set value = '1.2' where key = 'terms_versions_accepted';
select test.login('t1');
select test.eq((public.my_sharing_status() ->> 'terms_ok')::boolean, false, '목록에서 빠지면 terms_ok=false');
select test.throws($$select public.get_feed('all')$$, 'terms_outdated', '목록에서 빠지면 읽기 막힘');
select test.throws($$select public.accept_terms('1.1')$$, 'app_outdated', '목록에서 빠진 버전으로 동의 → app_outdated');
select test.admin();
select test.ok(not private.can_read(test.uid('t1')), '목록에서 빠지면 can_read=false');
select test.login('t1');
select public.accept_terms('1.2');
select test.eq((public.my_sharing_status() ->> 'terms_ok')::boolean, true, '새 버전 동의 후 terms_ok');
select test.user('t4');
select test.login('t4');
select test.throws($$select public.register_member('1.1')$$, 'app_outdated', '목록에서 빠진 버전으로 가입');
--    목록 설정을 지우면 지금 버전 하나만
select test.admin();
delete from private.settings where key = 'terms_versions_accepted';
select test.login('t4');
select test.throws($$select public.register_member('1.1')$$, 'app_outdated', '목록 없으면 지금 버전만');
--    목록에 지금 버전을 빠뜨려도 지금 버전은 됨
select test.admin();
insert into private.settings (key, value) values ('terms_versions_accepted', '1.1');
select test.login('t4');
select test.no_error($$select public.register_member('1.2')$$, '목록에 없어도 지금 버전은 됨');
--    보호자 동의서 버전도 같은 방식
select test.admin();
update private.settings set value = 'guardian-2' where key = 'consent_version';
insert into private.settings (key, value) values ('consent_versions_accepted', 'guardian-1,guardian-2');
insert into auth.users (id, email, raw_user_meta_data) values (test.uid('tg'), 'tg@example.com', '{"guardian_only": true}');
select test.login('tg');
select test.no_error($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1')$$,
                     '목록에 있는 옛 동의서 버전');
select test.no_error($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-2')$$,
                     '새 동의서 버전');
select test.admin();
update private.settings set value = 'guardian-2' where key = 'consent_versions_accepted';
select test.login('tg');
select test.throws($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1')$$,
                   'app_outdated', '목록에서 빠진 동의서 버전');
select test.admin();
delete from private.settings where key in ('terms_versions_accepted', 'consent_versions_accepted');
update private.settings set value = '1.1' where key = 'terms_version';
update private.settings set value = 'guardian-1' where key = 'consent_version';
--    판단 도우미는 앱이 못 부름
select test.ok(not has_function_privilege('authenticated', 'private.terms_accepted(text)', 'EXECUTE')
               and not has_function_privilege('authenticated', 'private.consent_accepted(text)', 'EXECUTE')
               and not has_function_privilege('authenticated', 'private.version_accepted(text,text,text)', 'EXECUTE'),
               '버전 도우미는 private');

-- 4) 보호자 동의를 만들 때 시간이 지난 토큰을 같이 지움 (RET-1)
insert into private.guardian_tokens (token_hash, guardian_id, guardian_email_hash, guardian_email_masked,
                                     minor_until, consent_version, expires_at)
values (extensions.digest('expired-x', 'sha256'), gen_random_uuid(), 'h', 'm', current_date + 10, 'guardian-1', now() - interval '1 minute'),
       (extensions.digest('alive-x', 'sha256'), gen_random_uuid(), 'h', 'm', current_date + 10, 'guardian-1', now() + interval '10 minutes');
insert into auth.users (id, email, raw_user_meta_data) values (test.uid('tg2'), 'tg2@example.com', '{"guardian_only": true}');
select test.login('tg2');
select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1');
select test.admin();
select test.eq((select count(*)::int from private.guardian_tokens where expires_at <= now()), 0, '시간 지난 토큰 지움');
select test.ok(exists (select 1 from private.guardian_tokens where token_hash = extensions.digest('alive-x', 'sha256')), '살아 있는 토큰은 남음');

-- 5) 어린이 안전 신고: 한 사람은 7일에 한 번만 아이 글을 바로 숨김 (SR-05)
select test.member('ck', current_date + 300);
select test.member(n) from unnest(array['cr', 'cr2', 'cr3', 'cadult']) n;
select test.befriend('ck', n) from unnest(array['cr', 'cr2', 'cr3']) n;
select test.befriend('cadult', 'cr');
create temp table ckp on commit drop as select n, test.ready_post('ck', 'friends') as id from generate_series(1, 5) n;
grant select on ckp to authenticated;
select test.ready_post('cadult', 'friends') as p \gset ad_
select test.login('cr');
select public.report_post((select id from ckp where n = 1), 'child_safety');
select public.report_post((select id from ckp where n = 2), 'child_safety');
select test.admin();
select test.ok((select hidden_at is not null from public.posts where id = (select id from ckp where n = 1)), '첫 어린이 안전 신고 → 바로 숨김');
select test.ok((select hidden_at is null from public.posts where id = (select id from ckp where n = 2)), '같은 사람 두 번째 → 안 숨김');
--    다른 사람의 첫 신고는 바로 숨김
select test.login('cr2');
select public.report_post((select id from ckp where n = 2), 'child_safety');
select test.admin();
select test.ok((select hidden_at is not null from public.posts where id = (select id from ckp where n = 2)), '다른 사람의 첫 신고 → 숨김');
--    7일이 지나면 다시 한 번
update public.reports set created_at = now() - interval '8 days' where reporter_id = test.uid('cr');
select test.login('cr');
select public.report_post((select id from ckp where n = 3), 'child_safety');
select test.admin();
select test.ok((select hidden_at is not null from public.posts where id = (select id from ckp where n = 3)), '7일 지나면 다시 바로 숨김');
--    사람 신고(어린이 안전)도 셈
select test.login('cr3');
select public.report_user(test.uid('ck'), 'child_safety');
select public.report_post((select id from ckp where n = 4), 'child_safety');
select test.admin();
select test.ok((select hidden_at is null from public.posts where id = (select id from ckp where n = 4)), '사람 신고 뒤 글 신고 → 안 숨김');
select test.eq((select count(*)::int from public.reports where post_id = (select id from ckp where n = 4)), 1, '신고 기록은 남음');
--    한 사람이 아이 글 5개를 다 숨기지 못함 (v05)
select test.login('cr2');
select public.report_post(id, 'child_safety') from ckp where n in (4, 5);
select test.admin();
select test.eq((select count(*)::int from public.posts p join ckp k on k.id = p.id where p.hidden_at is not null), 3,
               '아이 글 5개 중 숨김은 3개 (신고자마다 7일에 첫 신고만)');
--    어른 글은 보통 규칙 (한 명은 안 숨김)
select test.login('cr');
select public.report_post(:'ad_p', 'child_safety');
select test.admin();
select test.ok((select hidden_at is null from public.posts where id = :'ad_p'), '어른 글은 한 명 신고로 안 숨김');

-- 6) 차단은 내가 그 사람 글에 남긴 반응만 지움 (SR-07): 차단→풀기로 누가 싫어요를 눌렀는지 알 수 없음
select test.member(n) from unnest(array['v7a', 'v7m1', 'v7m2', 'v7m3', 'v7fill']) n;
select test.team('v7a', array['v7m1', 'v7m2', 'v7m3']) as t \gset v7t_
select test.ready_post('v7a', 'team', :'v7t_t') as p \gset v7ap_
select test.ready_post('v7a', 'team', :'v7t_t') as p \gset v7ap2_
select test.ready_post('v7m2', 'team', :'v7t_t') as p \gset v7mp_
select test.ready_post('v7m3', 'team', :'v7t_t') as p \gset v7m3p_
create temp table v7f on commit drop as select test.ready_post('v7fill') as id from generate_series(1, 10);
grant select on v7f to authenticated;
select test.login('v7m2');
select count(public.set_reaction(id, 'like')) from v7f;
select public.set_reaction(:'v7ap_p', 'dislike');
select test.login('v7m3');
select public.set_reaction(:'v7ap_p', 'like');
select test.login('v7a');
select public.set_reaction(:'v7mp_p', 'like');
select test.eq((select dislike_count || ':' || like_count from public.my_post_stats(array[:'v7ap_p'::uuid])), '1:1', '싫어요 1·좋아요 1');
select public.block_user(test.uid('v7m1'));
select public.unblock_user(test.uid('v7m1'));
select public.block_user(test.uid('v7m2'));
select public.unblock_user(test.uid('v7m2'));
select test.eq((select dislike_count || ':' || like_count from public.my_post_stats(array[:'v7ap_p'::uuid])), '1:1',
               '차단·풀기 뒤에도 그대로 (누가 눌렀는지 안 드러남)');
select test.admin();
select test.ok(not exists (select 1 from public.reactions where user_id = test.uid('v7a') and post_id = :'v7mp_p'),
               '차단한 사람이 남긴 반응은 지워짐');
--    차단 중에는 서로 새 반응을 못 남김
select test.login('v7a');
select public.block_user(test.uid('v7m3'));
select test.login('v7m3');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'v7ap2_p'), 'not_found', '차단당한 사람은 새 반응 못 남김');
select test.login('v7a');
select test.throws(format($$select public.set_reaction(%L, 'like')$$, :'v7m3p_p'), 'not_found', '차단한 사람도 새 반응 못 남김');

-- 7) 닉네임 전화번호 (SR-12): 만들 때·바꿀 때만 거름
select test.member('nk');
select test.login('nk');
select test.throws($$update public.profiles set nickname = '01012345678' where id = auth.uid()$$, 'text_not_allowed', '전화번호 닉네임');
select test.throws($$update public.profiles set nickname = '010_12345678' where id = auth.uid()$$, 'text_not_allowed', '밑줄 넣은 전화번호 닉네임');
select test.throws($$update public.profiles set nickname = 'a0101234567' where id = auth.uid()$$, 'text_not_allowed', '글자 붙은 전화번호 닉네임');
select test.no_error($$update public.profiles set nickname = 'Kim_010' where id = auth.uid()$$, '숫자가 조금 있는 닉네임은 됨');
select test.throws($$update public.profiles set nickname = 'x.com' where id = auth.uid()$$, '23514', '형식이 틀리면 표 검사(23514)');
select test.user('nk2');
select test.login('nk2');
select public.register_member('1.1');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), '01098765432', '드럼')$$,
                   'text_not_allowed', '전화번호 닉네임으로 만들기');
--    예전부터 있던 닉네임은 바꿀 때만 봄 (악기는 고칠 수 있음)
select test.admin();
set local session_replication_role = replica;    -- 트리거를 잠깐 끄고 예전 닉네임 흉내
update public.profiles set nickname = '01011112222' where id = test.uid('nk');
set local session_replication_role = origin;
select test.login('nk');
select test.no_error($$update public.profiles set instrument = '피아노' where id = auth.uid()$$, '예전 닉네임이어도 악기 고치기 됨');
select test.admin();
update public.profiles set nickname = '금지말닉' where id = test.uid('nk');
select private.mod_add_banned_term('금지말');
select test.login('nk');
select test.no_error($$update public.profiles set instrument = '드럼' where id = auth.uid()$$, '나중에 생긴 금칙어 닉네임이어도 악기 고치기 됨');
select test.throws($$update public.profiles set nickname = '금지말닉2' where id = auth.uid()$$, 'text_not_allowed', '바꿀 땐 금칙어 거름');

-- 8) 신고당한 사람이 탈퇴해도 신고 기록은 남음 (RLS-6, SPEC-1)
select test.member('v6_adult');
select test.member('v6_kid', current_date + 365);
select test.befriend('v6_adult', 'v6_kid');
select test.post('v6_adult', 'friends') as p \gset v6_
select test.login('v6_kid');
select public.report_post(:'v6_p', 'child_safety');
select public.report_user(test.uid('v6_adult'), 'child_safety');
select test.admin();
select test.eq((select string_agg(coalesce(target_nickname, '-'), ',') from public.reports where reporter_id = test.uid('v6_kid')),
               'v6_adult,v6_adult', '신고할 때 닉네임을 적어 둠');
--    신고 뒤 닉네임을 바꿔도 기록은 신고 당시 닉네임
select test.login('v6_adult');
update public.profiles set nickname = 'v6_renamed' where id = auth.uid();
select test.admin();
select test.eq((select count(*)::int from private.mod_open_reports where target_user_id = test.uid('v6_adult')
                and author_nickname = 'v6_renamed'), 2, '살아 있는 동안 운영자 목록은 지금 닉네임');
select test.login('v6_adult');
select public.delete_my_account();
select test.admin();
select test.eq((select count(*)::int from public.reports where reporter_id = test.uid('v6_kid') and reason = 'child_safety'
                and target_user_id is null and target_deleted_at is not null and target_nickname = 'v6_adult'), 2,
               '탈퇴해도 어린이 안전 신고 2건 남음');
select test.eq((select count(*)::int from private.mod_open_reports
                where target_user_id is null and author_nickname = 'v6_adult' and target_deleted_at is not null), 2,
               '운영자 열린 신고 목록에도 2건 (신고 당시 닉네임)');
--    신고만 받은 채 닉네임 없이 지워져도 (프로필 없음) 줄은 남음
select test.member('v6_np');
select test.login('v6_kid');
select public.report_user(test.uid('v6_np'), 'spam');
select test.admin();
delete from public.profiles where id = test.uid('v6_np');
delete from auth.users where id = test.uid('v6_np');
select test.eq((select count(*)::int from public.reports where reporter_id = test.uid('v6_kid') and reason = 'spam'
                and target_user_id is null and target_nickname = 'v6_np'), 1, '신고 당시 닉네임으로 남음');
--    탈퇴한 사람이 여럿이어도 운영자 목록에서 한 건씩 따로
select test.eq((select count(*)::int from private.mod_open_reports
                where target_user_id is null and kind = 'user' and author_nickname in ('v6_adult', 'v6_np')), 2,
               '대상이 지워진 사람 신고는 따로 보임');
--    대상이 지워진 신고는 사람 신고 중복 검사에 걸리지 않음
select test.member('v6_new');
select test.login('v6_kid');
select public.report_user(test.uid('v6_new'), 'spam');
select test.admin();
select test.eq((select count(*)::int from public.reports where reporter_id = test.uid('v6_kid') and target_user_id = test.uid('v6_new')), 1,
               '새 사람 신고는 됨');
select test.login('v6_kid');
select public.report_user(test.uid('v6_new'), 'abuse');
select test.admin();
select test.eq((select count(*)::int from public.reports where reporter_id = test.uid('v6_kid') and target_user_id = test.uid('v6_new')), 1,
               '같은 사람 열린 신고는 하나');
rollback;
