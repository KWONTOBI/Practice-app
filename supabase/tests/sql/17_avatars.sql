-- 17 프로필 이모지·사진: 정하기, 보이는 범위(팀/모두), 사진 올리기, 만 14세 미만, 신고·숨김, 탈퇴
begin;

-- 도우미: 지금 로그인한 사람에게 그 사람의 그림이 보이나 (이모지 또는 사진 경로, 안 보이면 null)
create function test.avatar_of(name text) returns text language sql as $$
  select coalesce(g.emoji, g.photo_path) from public.get_avatars(array[md5(name)::uuid]) g
$$;
-- 사진 올려서 정하기까지. 끝나면 그 사람으로 로그인한 상태
create function test.photo(name text, aud text) returns text language plpgsql as $$
declare p text;
begin
  perform test.login(name);
  p := public.start_avatar_photo();
  perform storage_mock.upload('avatars', p, 'image/jpeg', 20000);
  perform public.set_avatar(null, p, aud);
  return p;
end $$;
grant execute on function test.avatar_of(text), test.photo(text, text) to authenticated;

select test.member('av_a');      -- 주인공
select test.member('av_mate');   -- 같은 팀
select test.member('av_fr');     -- 친구 (팀은 다름)
select test.member('av_x');      -- 모르는 사람
select test.member('av_kid', (current_date + interval '2 years')::date);
select test.team('av_a', array['av_mate', 'av_kid']) as team \gset
select test.befriend('av_a', 'av_fr');

-- 1) 이모지: 팀만 → 같은 팀만 보임. 모두 → 응원 이용자 모두
select test.login('av_a');
select test.eq((select count(*)::int from public.my_avatar()), 0, '처음엔 없음');
select public.set_avatar('🎸', null, 'team');
select test.eq((select m.emoji || '/' || m.audience || '/' || m.hidden from public.my_avatar() m), '🎸/team/false', '내 것');
select test.eq(test.avatar_of('av_a'), '🎸', '나는 내 것이 보임');
select test.login('av_mate'); select test.eq(test.avatar_of('av_a'), '🎸', '팀원은 보임');
select test.login('av_kid');  select test.eq(test.avatar_of('av_a'), '🎸', '어린이 팀원도 보임');
select test.login('av_fr');   select test.eq(test.avatar_of('av_a'), null, '친구라도 팀이 다르면 안 보임');
select test.login('av_x');    select test.eq(test.avatar_of('av_a'), null, '모르는 사람은 안 보임');
select test.login('av_a');    select public.set_avatar('🎸', null, 'all');
select test.login('av_fr');   select test.eq(test.avatar_of('av_a'), '🎸', '모두: 친구');
select test.login('av_x');    select test.eq(test.avatar_of('av_a'), '🎸', '모두: 모르는 사람');
-- 여러 명 한 번에: 볼 수 있는 것만
select test.eq((select count(*)::int from public.get_avatars(array[test.uid('av_a'), test.uid('av_mate'), test.uid('nobody')])), 1, '볼 수 있는 것만');
select test.throws('select * from public.get_avatars(array_fill(gen_random_uuid(), array[101]))', 'invalid_input', '100명까지');
select test.throws('select * from public.get_avatars(null)', 'invalid_input', 'null');

-- 2) 잘못된 값
select test.login('av_a');
select test.throws($$select public.set_avatar('🖕', null, 'all')$$, 'invalid_input', '목록에 없는 이모지');
select test.throws($$select public.set_avatar('바보', null, 'all')$$, 'invalid_input', '글자');
select test.throws($$select public.set_avatar('🎸🎸', null, 'all')$$, 'invalid_input', '두 개');
select test.throws($$select public.set_avatar('', null, 'all')$$, 'invalid_input', '빈 글자');
select test.throws($$select public.set_avatar(null, null, 'all')$$, 'invalid_input', '둘 다 없음');
select test.throws($$select public.set_avatar('🎸', 'x', 'all')$$, 'invalid_input', '둘 다 있음');
select test.throws($$select public.set_avatar('🎸', null, 'me')$$, 'invalid_input', '나만은 서버에 안 둠');
select test.throws($$select public.set_avatar('🎸', null, 'friends')$$, 'invalid_input', '없는 범위');
select test.throws($$select public.set_avatar(null, 'a/b.jpg', 'all')$$, 'not_found', '받은 적 없는 경로');

-- 3) 사진: 받은 경로에만, JPEG 만, 200KB 까지. 정하기 전에는 이모지가 그대로 보임
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/jpeg', 100)$$, test.uid('av_a') || '/x.jpg'), '42501', '아무 경로나 못 올림');
select public.start_avatar_photo() as p1 \gset
select test.throws(format($$select public.set_avatar(null, %L, 'team')$$, :'p1'), 'upload_missing', '안 올리고 정하기');
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/png', 100)$$, :'p1'), 'storage_415', 'PNG 안 됨');
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/jpeg', 204801)$$, :'p1'), 'storage_413', '200KB 넘음');
select storage_mock.upload('avatars', :'p1', 'image/jpeg', 20000);
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/jpeg', 30000, true)$$, :'p1'), '42501', '덮어쓰기 안 됨');
select test.login('av_x');
select test.eq(test.avatar_of('av_a'), '🎸', '정하기 전에는 그대로');
select test.ok(not storage_mock.can_sign('avatars', :'p1'), '정하기 전 사진은 남이 못 봄');
select test.throws(format($$select public.set_avatar(null, %L, 'all')$$, :'p1'), 'not_found', '남의 사진 경로로 정하기');
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/jpeg', 100)$$, test.uid('av_a') || '/y.jpg'), '42501', '남의 폴더');
select test.login('av_a');
select public.set_avatar(null, :'p1', 'team');
select public.set_avatar(null, :'p1', 'team');   -- 같은 요청을 두 번 보내도 됨
select test.login('av_mate');
select test.eq(test.avatar_of('av_a'), :'p1', '팀원은 사진이 보임');
select test.ok(storage_mock.can_sign('avatars', :'p1'), '팀원은 사진 주소를 받음');
select test.eq(storage_mock.remove('avatars', array[:'p1']), 0, '남의 사진은 못 지움');
select test.login('av_x');
select test.ok(not storage_mock.can_sign('avatars', :'p1'), '모르는 사람은 사진 주소를 못 받음');
-- 새 사진으로 바꾸면 옛 사진은 남이 못 봄, 주인은 지울 수 있음
select test.photo('av_a', 'all') as p2 \gset
select test.login('av_x');
select test.ok(storage_mock.can_sign('avatars', :'p2') and not storage_mock.can_sign('avatars', :'p1'), '새 사진만');
select test.login('av_a');
select test.eq(storage_mock.remove('avatars', array[:'p1']), 1, '내 옛 사진 지우기');
-- 1시간이 지난 경로에는 못 올림
select public.start_avatar_photo() as p3 \gset
select test.admin();
update public.avatars set pending_at = now() - interval '61 minutes' where user_id = test.uid('av_a');
select test.login('av_a');
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/jpeg', 100)$$, :'p3'), '42501', '한 시간 지난 경로');

-- 4) 차단·정지하면 안 보임
select test.login('av_x');
select public.block_user(test.uid('av_a'));
select test.eq(test.avatar_of('av_a'), null, '차단한 사람 것은 안 보임');
select test.login('av_a');
select public.block_user(test.uid('av_mate'));
select test.login('av_mate');
select test.eq(test.avatar_of('av_a'), null, '나를 차단한 사람 것도 안 보임');
select test.login('av_x'); select public.unblock_user(test.uid('av_a'));
select test.login('av_a'); select public.unblock_user(test.uid('av_mate'));
select test.admin();
select private.mod_suspend(test.uid('av_a'), 'infinity', '시험');
select test.login('av_x');
select test.eq(test.avatar_of('av_a'), null, '정지된 사람 것은 안 보임');
select test.ok(not storage_mock.can_sign('avatars', :'p2'), '정지된 사람 사진도');
select test.login('av_a');
select test.throws($$select public.set_avatar('🎹', null, 'all')$$, 'suspended', '정지 중 바꾸기');
select test.throws($$select public.start_avatar_photo()$$, 'suspended', '정지 중 사진');
select test.no_error($$select public.clear_avatar()$$, '정지 중에도 내릴 수 있음');
select test.eq((select count(*)::int from public.my_avatar()), 0, '내리면 없음');
select test.admin();
select private.mod_suspend(test.uid('av_a'), null, null);

-- 5) 만 14세 미만: 사진은 서버에 못 올림, 모두에게는 못 보임, 팀에게 이모지만
select test.login('av_kid');
select test.throws($$select public.start_avatar_photo()$$, 'minor_photo_not_allowed', '어린이 사진');
select test.throws($$select public.set_avatar('🐶', null, 'all')$$, 'minor_public_not_allowed', '어린이 모두');
select test.throws($$select public.set_avatar(null, 'a/b.jpg', 'team')$$, 'minor_photo_not_allowed', '어린이 사진 정하기');
select public.set_avatar('🐶', null, 'team');
select test.login('av_a');  select test.eq(test.avatar_of('av_kid'), '🐶', '어린이 이모지는 팀원에게');
select test.login('av_x');  select test.eq(test.avatar_of('av_kid'), null, '모르는 사람은 못 봄');
-- 사진 경로를 관리자가 억지로 넣어 두어도 저장소가 막음
select test.admin();
update public.avatars set pending_path = test.uid('av_kid') || '/z.jpg', pending_at = now() where user_id = test.uid('av_kid');
select test.login('av_kid');
select test.throws(format($$select storage_mock.upload('avatars', %L, 'image/jpeg', 100)$$, test.uid('av_kid') || '/z.jpg'), '42501', '어린이는 저장소에서도 막힘');

-- 6) 신고: 신고한 사람에게는 바로 안 보임, 3명이면 모두에게 숨김, 새로 골라도 숨김 유지
select test.login('av_a');  select public.set_avatar('👻', null, 'all');
select test.login('av_x');
select test.throws(format('select public.report_avatar(%L, ''spam'')', test.uid('av_x')), 'invalid_input', '내 것 신고');
select test.throws(format('select public.report_avatar(%L, ''nope'')', test.uid('av_a')), 'invalid_input', '없는 이유');
select test.throws(format('select public.report_avatar(%L, ''spam'')', test.uid('av_mate')), 'not_found', '그림이 없는 사람');
select test.throws(format('select public.report_avatar(%L, ''spam'')', test.uid('av_kid')), 'not_found', '안 보이는 그림');
select public.report_avatar(test.uid('av_a'), 'abuse');
select public.report_avatar(test.uid('av_a'), 'abuse');   -- 두 번 눌러도 한 번
select test.eq(test.avatar_of('av_a'), null, '신고한 사람에게는 안 보임');
select test.login('av_mate'); select test.eq(test.avatar_of('av_a'), '👻', '다른 사람에게는 아직 보임');
select test.login('av_fr');   select public.report_avatar(test.uid('av_a'), 'child_safety');   -- 이모지는 한 번에 안 숨김
select test.login('av_mate'); select test.eq(test.avatar_of('av_a'), '👻', '2명까지는 보임');
select test.admin();
select test.eq((select title || '/' || kind || '/' || reporters || '/' || avatar_now || '/' || author_nickname
                from private.mod_open_reports where target_user_id = test.uid('av_a')), '👻/avatar/2/👻/av_a', '운영자 신고 목록');
select test.login('av_mate'); select public.report_avatar(test.uid('av_a'), 'other');
select test.login('av_kid');  select test.eq(test.avatar_of('av_a'), null, '3명이 신고하면 모두에게 숨김');
select test.login('av_a');
select test.eq((select m.emoji || '/' || m.hidden from public.my_avatar() m), '👻/true', '주인은 숨겨진 걸 앎');
select public.set_avatar('🎹', null, 'all');
select test.login('av_kid');  select test.eq(test.avatar_of('av_a'), null, '새로 골라도 숨김 유지');
select test.login('av_a');    select public.clear_avatar();
select test.eq((select coalesce(m.emoji, '-') || '/' || m.hidden from public.my_avatar() m), '-/true', '지워도 숨김 유지');
select public.set_avatar('🥁', null, 'all');
select test.login('av_kid');  select test.eq(test.avatar_of('av_a'), null, '지웠다 골라도 숨김 유지');
-- 운영자가 괜찮다고 하면 다시 보이고, 새 신고로 안 숨음 (신고한 사람에게는 새 그림이라 보임)
select test.admin();
update public.reports set created_at = now() - interval '1 minute' where kind = 'avatar';   -- 한 트랜잭션에서는 now() 가 멈춰 있어서
select private.mod_hide_avatar(test.uid('av_a'), false);
select test.eq((select count(*)::int from private.mod_open_reports where target_user_id = test.uid('av_a')), 0, '신고 처리됨');
select test.login('av_x');    select test.eq(test.avatar_of('av_a'), '🥁', '다시 보임');
select public.report_avatar(test.uid('av_a'), 'spam');
select test.login('av_mate'); select public.report_avatar(test.uid('av_a'), 'spam');
select test.login('av_fr');   select public.report_avatar(test.uid('av_a'), 'spam');
select test.login('av_kid');  select test.eq(test.avatar_of('av_a'), '🥁', '운영자가 괜찮다고 한 것은 신고로 안 숨음');

-- 7) 사진을 어린이 안전으로 신고: 1번에 숨김, 같은 사람은 하루 한 번만
select test.photo('av_mate', 'all') as pm \gset
select test.photo('av_fr', 'all') as pf \gset
select test.login('av_x');
select public.report_avatar(test.uid('av_mate'), 'child_safety');
select public.report_avatar(test.uid('av_fr'), 'child_safety');
select test.login('av_a');
select test.eq(test.avatar_of('av_mate'), null, '사진 + 어린이 안전 = 바로 숨김');
select test.ok(not storage_mock.can_sign('avatars', :'pm'), '파일도 못 봄');
select test.eq(test.avatar_of('av_fr'), :'pf', '같은 사람의 두 번째는 바로 숨기지 않음');
select test.admin();
select test.eq((select title from private.mod_open_reports where target_user_id = test.uid('av_mate')),
               '사진 ' || split_part(:'pm', '/', 2), '신고 기록에는 파일 이름만 (계정 번호 없음)');
-- 운영자가 없애면 파일 경로를 돌려주고, 새로 고를 수 있음
select test.eq(private.mod_delete_avatar(test.uid('av_mate')), :'pm', '없애기');
select test.throws(format('select private.mod_delete_avatar(%L)', test.uid('av_mate')), 'not_found', '두 번 없애기');
select test.throws(format('select private.mod_hide_avatar(%L, true)', test.uid('av_mate')), 'not_found', '없는 것 숨기기');
select test.login('av_mate'); select public.set_avatar('🐻', null, 'all');
select test.login('av_a');    select test.eq(test.avatar_of('av_mate'), '🐻', '새로 고르면 보임');
select test.admin();          select private.mod_hide_avatar(test.uid('av_mate'), true);
select test.login('av_a');    select test.eq(test.avatar_of('av_mate'), null, '운영자가 숨김');

-- 8) 횟수 한도
select test.reset_rates();
select test.login('av_a');
do $$ begin for i in 1..20 loop perform public.start_avatar_photo(); end loop; end $$;
select test.throws('select public.start_avatar_photo()', 'rate_limited', '사진은 하루 20번');

-- 9) 탈퇴: 줄은 지워지고, 남은 파일은 운영자 정리 목록에 나옴. 동의 철회 파일 목록에도 사진이 나옴
select test.admin();
insert into private.guardian_consents (child_id, guardian_email_hash, guardian_email_masked, consent_version)
values (test.uid('av_fr'), private.email_hash('p@example.com'), 'p***', 'guardian-1');   -- 만 14세가 지난 아이
select test.eq((select files from private.mod_withdraw_consent('p@example.com')), array['avatars/' || :'pf'], '철회 파일 목록');
update storage.objects set created_at = now() - interval '2 days' where bucket_id = 'avatars';
select test.ok(not exists (select 1 from private.mod_orphan_files where name = :'pf'), '쓰는 사진은 정리 목록에 없음');
delete from auth.users where id = test.uid('av_fr');
select test.eq((select count(*)::int from public.avatars where user_id = test.uid('av_fr')), 0, '탈퇴하면 줄이 지워짐');
select test.eq((select bucket_id from private.mod_orphan_files where name = :'pf'), 'avatars', '남은 사진은 정리 목록에');
select test.ok((select owner is null and owner_id is null from storage.objects where name = :'pf'), '파일 주인 표시도 비움');

-- 10) 로그인 안 함·가입 안 함
select test.anon();
select test.throws('select public.my_avatar()', '42501', '로그인 안 한 사람');
select test.user('av_new');
select test.login('av_new');
select test.throws($$select public.set_avatar('🎸', null, 'team')$$, 'not_registered', '가입 전');
select test.eq(test.avatar_of('av_a'), null, '가입 전에는 남의 것이 안 보임');
rollback;
