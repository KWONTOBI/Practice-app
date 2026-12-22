-- 07 친구 요청·친구·차단
begin;
select test.admin();
select test.member(n) from unnest(array['fa', 'fb', 'fc', 'fd', 'fe', 'fg', 'fsusp']) n;
select test.member('fkid', current_date + 500);
update private.member_status set suspended_until = now() + interval '1 day' where user_id = test.uid('fsusp');

-- 1) send_friend_request 의 모든 상태
select test.login('fa');
select test.eq(public.send_friend_request('없는닉네임'), 'not_found', 'not_found (없음)');
select test.eq(public.send_friend_request('fsusp'), 'not_found', 'not_found (정지된 사람)');
select test.eq(public.send_friend_request(' FA '), 'self', 'self (대소문자·빈칸 무시)');
select test.eq(public.send_friend_request('fkid'), 'not_found', '어른 → 미성년 not_found');
select test.eq(public.send_friend_request('FB'), 'sent', 'sent');
select test.eq(public.send_friend_request('fb'), 'already_sent', 'already_sent');
select test.admin();
select test.ok(not exists (select 1 from public.friend_requests where to_id = test.uid('fkid')), '미성년에게 간 요청 줄 없음');
select test.eq((select count(*)::int from public.friend_requests where from_id = test.uid('fa') and to_id = test.uid('fb')), 1, '요청 1줄');
-- 교차 요청 → accepted
select test.login('fb');
select test.eq(public.send_friend_request('fa'), 'accepted', '교차 요청 accepted');
select test.eq(public.send_friend_request('fa'), 'already_friends', 'already_friends');
select test.admin();
select test.ok(exists (select 1 from public.friendships where user_a = least(test.uid('fa'), test.uid('fb'))
                       and user_b = greatest(test.uid('fa'), test.uid('fb'))), '친구 1줄');
select test.ok(not exists (select 1 from public.friend_requests where from_id in (test.uid('fa'), test.uid('fb'))
                           and to_id in (test.uid('fa'), test.uid('fb'))), '요청 0줄');
-- 미성년 → 어른 'sent', 어른이 수락하면 친구
select test.login('fkid');
select test.eq(public.send_friend_request('fc'), 'sent', '미성년 → 어른 sent');
select test.login('fc');
select test.eq((select string_agg(nickname || ':' || state, ',') from public.list_friends()), 'fkid:incoming', '받은 요청 목록');
select public.respond_friend_request(test.uid('fkid'), true);
select test.eq((select string_agg(nickname || ':' || state, ',') from public.list_friends()), 'fkid:friend', '수락 뒤 친구');
-- 미성년끼리는 됨
select test.member('fkid2', current_date + 100);
select test.login('fkid2');
select test.eq(public.send_friend_request('fkid'), 'sent', '미성년 → 미성년 sent');

-- 2) 응답: 나에게 온 게 아닌 요청 → not_found, null → invalid_input, 거절
select test.login('fd');
select test.eq(public.send_friend_request('fe'), 'sent', 'fd → fe');
select test.login('fg');
select test.throws(format('select public.respond_friend_request(%L, true)', test.uid('fd')), 'not_found', '남의 요청 수락');
select test.throws(format('select public.respond_friend_request(%L, false)', test.uid('fd')), 'not_found', '남의 요청 거절');
select test.throws(format('select public.respond_friend_request(%L, null)', test.uid('fd')), 'invalid_input', '응답 null');
select test.throws('select public.respond_friend_request(null, true)', 'not_found', '보낸 사람 null');
select test.login('fd');
select test.throws(format('select public.respond_friend_request(%L, true)', test.uid('fe')), 'not_found', '내가 보낸 요청을 내가 수락');
select test.login('fe');
select public.respond_friend_request(test.uid('fd'), false);
select test.admin();
select test.ok(not exists (select 1 from public.friend_requests where from_id = test.uid('fd')), '거절 뒤 요청 없음');
select test.ok(not exists (select 1 from public.friendships where test.uid('fd') in (user_a, user_b)), '거절 뒤 친구 없음');
-- 거절 뒤 다시 요청할 수 있고, 취소할 수 있음
select test.login('fd');
select test.eq(public.send_friend_request('fe'), 'sent', '거절 뒤 다시 요청');
select public.cancel_friend_request(test.uid('fe'));
select test.eq((select count(*)::int from public.list_friends()), 0, '취소 뒤 목록 비어 있음');

-- 3) 제3자는 친구 관계를 못 지움
select test.login('fg');
select public.remove_friend(test.uid('fa'));
select public.remove_friend(test.uid('fb'));
select test.admin();
select test.ok(exists (select 1 from public.friendships where user_a = least(test.uid('fa'), test.uid('fb'))
                       and user_b = greatest(test.uid('fa'), test.uid('fb'))), '제3자가 지운 뒤에도 친구');
select test.login('fb');
select public.remove_friend(test.uid('fa'));
select test.admin();
select test.ok(not exists (select 1 from public.friendships where test.uid('fa') in (user_a, user_b)
                           and test.uid('fb') in (user_a, user_b)), '본인이 끊으면 사라짐');

-- 4) 하루 20번 → 21번째 'limit' (실패한 시도도 셈)
select test.reset_rates();
select test.login('fg');
select public.send_friend_request('없는사람' || n) from generate_series(1, 20) n;
select test.eq(public.send_friend_request('fa'), 'limit', '21번째 요청 limit');
select test.admin();
select test.ok(not exists (select 1 from public.friend_requests where from_id = test.uid('fg')), 'limit 일 때 줄 없음');
-- 보낸 요청 50개 한도
select test.reset_rates();
select test.member('many' || n) from generate_series(1, 50) n;
insert into public.friend_requests (from_id, to_id) select test.uid('fc'), test.uid('many' || n) from generate_series(1, 50) n;
select test.member('fh');
select test.login('fc');
select test.eq(public.send_friend_request('fh'), 'limit', '보낸 요청 50개면 limit');
select test.reset_rates();

-- 5) 차단: 친구·요청·양방향 반응이 없어짐, 차단당한 쪽의 새 요청은 'sent' 인데 줄 없음
select test.befriend('fa', 'fe');
select test.ready_post('fa') as p \gset a_post_
select test.ready_post('fe') as p \gset e_post_
insert into public.friend_requests (from_id, to_id) values (test.uid('fe'), test.uid('fa'));
-- 반응을 만들려면 좋아요가 필요 없음 (좋아요만)
select test.login('fa');
select public.set_reaction(:'e_post_p', 'like');
select test.login('fe');
select public.set_reaction(:'a_post_p', 'like');
select test.eq(public.send_friend_request('fa'), 'already_friends', '차단 전 친구');
select test.login('fa');
select public.block_user(test.uid('fe'));
select public.block_user(test.uid('fe'));   -- 두 번 해도 됨
select test.admin();
select test.ok(not exists (select 1 from public.friendships where test.uid('fa') in (user_a, user_b) and test.uid('fe') in (user_a, user_b)), '차단 뒤 친구 없음');
select test.ok(not exists (select 1 from public.friend_requests where from_id in (test.uid('fa'), test.uid('fe')) and to_id in (test.uid('fa'), test.uid('fe'))), '차단 뒤 요청 없음');
select test.ok(not exists (select 1 from public.reactions where user_id = test.uid('fa') and post_author_id = test.uid('fe')), '차단 뒤 내가 남긴 반응 없음');
-- 상대가 내 글에 남긴 반응은 남음 (지우면 차단→통계→풀기로 누가 눌렀는지 알 수 있어서)
select test.ok(exists (select 1 from public.reactions where user_id = test.uid('fe') and post_author_id = test.uid('fa')), '차단 뒤 상대 반응은 남음');
select test.eq((select count(*)::int from public.blocks where blocker_id = test.uid('fa')), 1, '차단 1줄');
select test.login('fe');
select test.eq(public.send_friend_request('fa'), 'sent', '차단당한 쪽 요청은 sent 처럼');
select test.admin();
select test.ok(not exists (select 1 from public.friend_requests where from_id = test.uid('fe') and to_id = test.uid('fa')), '하지만 줄 없음');
select test.login('fa');
select test.eq(public.send_friend_request('fe'), 'blocked_by_me', '내가 차단한 사람에게 요청');
select test.throws(format('select public.block_user(%L)', test.uid('fa')), 'invalid_input', '나 자신 차단');
select test.throws('select public.block_user(null)', 'invalid_input', 'null 차단');
select test.throws(format('select public.block_user(%L)', test.uid('nobody')), 'not_found', '없는 사람 차단');

-- 6) list_* 에서 차단 사용자 빠짐 (차단 전에 있던 요청·친구는 이미 지워짐 → 관리자가 다시 넣어 봄)
select test.befriend('fa', 'fe');
insert into public.friend_requests (from_id, to_id) values (test.uid('fe'), test.uid('fa'));
select test.login('fa');
select test.ok(not exists (select 1 from public.list_friends() where user_id = test.uid('fe')), 'list_friends 에서 빠짐 (내가 차단)');
select test.login('fe');
select test.ok(not exists (select 1 from public.list_friends() where user_id = test.uid('fa')), 'list_friends 에서 빠짐 (나를 차단)');
select test.ok(not test.feed_has(:'a_post_p'), '나를 차단한 사람 글 안 보임');
select test.login('fa');
select test.eq((select string_agg(nickname, ',') from public.list_blocked()), 'fe', 'list_blocked');
-- 차단 상태에서는 요청 수락도 친구를 만들지 않음
select test.admin();
delete from public.friendships where test.uid('fa') in (user_a, user_b) and test.uid('fe') in (user_a, user_b);
select test.login('fa');
select public.respond_friend_request(test.uid('fe'), true);
select test.admin();
select test.ok(not exists (select 1 from public.friendships where test.uid('fa') in (user_a, user_b) and test.uid('fe') in (user_a, user_b)), '차단 중 수락해도 친구 안 됨');
-- 차단 풀기 → 다시 보이고 요청할 수 있음
select test.login('fa');
select public.unblock_user(test.uid('fe'));
select test.eq((select count(*)::int from public.list_blocked()), 0, '차단 풀림');
select test.eq(public.send_friend_request('fe'), 'sent', '차단 푼 뒤 요청');
select test.login('fe');
select test.ok(test.feed_has(:'a_post_p'), '차단 푼 뒤 글 보임');
-- 차단은 상대가 못 풂
select test.login('fd');
select public.block_user(test.uid('fg'));
select test.login('fg');
select public.unblock_user(test.uid('fd'));
select test.admin();
select test.ok(exists (select 1 from public.blocks where blocker_id = test.uid('fd') and blocked_id = test.uid('fg')), '차단당한 사람은 못 풂');
rollback;
