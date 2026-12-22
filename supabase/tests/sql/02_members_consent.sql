-- 02 가입·보호자 동의·정지·약관·동의 철회
begin;
select test.admin();

-- 0) 나이 계산
select test.eq(private.minor_until_from('2012-12'), date '2027-01-01', 'minor_until_from 2012-12');
select test.eq(private.minor_until_from('2012-13'), null::date, '13월은 null');
select test.eq(private.minor_until_from('2012-1'), null::date, '형식 틀림은 null');
select test.eq(private.mask_email('kim@gmail.com'), 'k***@g***.com', 'mask_email');
select test.eq(private.email_hash(' KIM@Gmail.com '), private.email_hash('kim@gmail.com'), 'email_hash 대소문자·공백 무시');

-- 1) 가입 전에는 쓰기(W)·읽기(R) 서버 함수가 모두 not_registered
select test.user('unreg');
select test.login('unreg');
select test.throws($$select public.create_post('g1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'not_registered', 'W create_post');
select test.throws($$select public.finish_post(gen_random_uuid())$$, 'not_registered', 'W finish_post');
select test.throws($$select public.update_post_audience(gen_random_uuid(), 'friends', null)$$, 'not_registered', 'W update_post_audience');
select test.throws($$select public.set_reaction(gen_random_uuid(), 'like')$$, 'not_registered', 'W set_reaction');
select test.throws($$select public.create_team('우리팀')$$, 'not_registered', 'W create_team');
select test.throws($$select public.join_team('ABCDEFGH')$$, 'not_registered', 'W join_team');
select test.throws($$select public.get_feed('all')$$, 'not_registered', 'R get_feed');
select test.throws($$select public.send_friend_request('nobody')$$, 'not_registered', 'R send_friend_request');
select test.throws($$select public.respond_friend_request(gen_random_uuid(), true)$$, 'not_registered', 'R respond(수락)');
select test.throws($$select public.report_post(gen_random_uuid(), 'spam')$$, 'not_registered', 'R report_post');
select test.throws($$select public.report_user(gen_random_uuid(), 'spam')$$, 'not_registered', 'R report_user');
select test.throws($$select public.accept_terms('1.1')$$, 'not_registered', 'accept_terms 가입 전');
-- 상태는 볼 수 있음
select test.eq((public.my_sharing_status() ->> 'registered')::boolean, false, '가입 전 registered=false');
select test.eq(public.my_sharing_status() ->> 'current_terms', '1.1', 'current_terms');
-- 가입 전 프로필 못 만듦
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'unreg', '드럼')$$,
                   'not_registered', '가입 전 프로필');

-- 2) 14세 이상 가입: 성공, 두 번째 already_registered, 모르는 버전 app_outdated (앱 업데이트 필요)
select test.user('adult1');
select test.login('adult1');
select test.throws($$select public.register_member('1.0')$$, 'app_outdated', '틀린 약관 버전');
select test.throws($$select public.register_member(null)$$, 'app_outdated', '약관 버전 null');
select public.register_member('1.1');
select test.throws($$select public.register_member('1.1')$$, 'already_registered', '두 번째 가입');
select test.eq((public.my_sharing_status() ->> 'registered')::boolean, true, 'registered=true');
select test.eq((public.my_sharing_status() ->> 'minor')::boolean, false, 'minor=false');
select test.eq((public.my_sharing_status() ->> 'has_profile')::boolean, false, 'has_profile=false');
select test.eq((public.my_sharing_status() ->> 'terms_ok')::boolean, true, 'terms_ok');
select test.eq((public.my_sharing_status() ->> 'consent_ok')::boolean, true, 'consent_ok (어른)');
-- 프로필 없으면 읽기 게이트가 no_profile
select test.throws($$select public.get_feed('all')$$, 'no_profile', '프로필 없음');
insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'adult1', '드럼');
select test.eq((select count(*)::int from public.get_feed('all')), 0, '프로필 만든 뒤 피드 읽기');

-- 3) 익명 로그인·이메일 없는 계정은 가입 불가
select test.user('anonu');
select test.login_anon_user('anonu');
select test.throws($$select public.register_member('1.1')$$, 'not_signed_in', '익명 register_member');
select test.throws($$select public.create_guardian_consent('2016-01', 'guardian-1')$$, 'not_signed_in', '익명 create_guardian_consent');
select test.throws($$select public.my_sharing_status()$$, 'not_signed_in', '익명 my_sharing_status');
select test.admin();
insert into auth.users (id, email) values (test.uid('noemail'), null);
select test.login('noemail');
select test.throws($$select public.register_member('1.1')$$, 'not_signed_in', '이메일 null register_member');
-- 로그인 안 한 authenticated (sub 없음)
select test.admin();
set local role authenticated;
select test.throws($$select public.register_member('1.1')$$, 'not_signed_in', 'sub 없는 register_member');

-- 4) 보호자 흐름
select test.admin();
insert into auth.users (id, email, raw_user_meta_data)
values (test.uid('guard1'), 'guard1@example.com', '{"guardian_only": true}');
select test.login('guard1');
select test.throws($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-0')$$,
                   'app_outdated', '틀린 동의 버전');
select test.throws($$select public.create_guardian_consent('2016-13', 'guardian-1')$$, 'invalid_input', '틀린 생년월');
select test.throws($$select public.create_guardian_consent('1899-05', 'guardian-1')$$, 'invalid_input', '1900년 이전');
select test.throws($$select public.create_guardian_consent(to_char(current_date + interval '2 months', 'YYYY-MM'), 'guardian-1')$$,
                   'invalid_input', '아직 안 온 달');
select test.throws($$select public.create_guardian_consent(to_char(current_date - interval '20 years', 'YYYY-MM'), 'guardian-1')$$,
                   'not_minor', '14세 이상 생년월');
select set_config('test.tok', public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1'), true);
select test.ok(current_setting('test.tok') ~ '^[0-9a-f]{48}$', '토큰 모양 (48자 hex)');
-- 같은 사용자(보호자 본인, 또는 보호자 이메일로 로그인한 아이)가 그 토큰으로 가입 → guardian_same_email
select test.throws(format('select public.register_member(%L, %L)', '1.1', current_setting('test.tok')),
                   'guardian_same_email', '보호자 본인이 토큰 사용');
-- 토큰 원문은 저장 안 함
select test.admin();
select test.ok(not exists (select 1 from private.guardian_tokens t
                           where encode(t.token_hash, 'hex') = current_setting('test.tok')), '토큰 원문 저장 안 함');
select test.eq((select guardian_email_masked from private.guardian_tokens where guardian_id = test.uid('guard1')),
               'g***@e***.com', '가린 이메일');

-- 아이 가입 (토큰 1회 성공)
select test.user('kid1');
select test.login('kid1');
select test.throws($$select public.register_member('1.1', 'deadbeef')$$, 'consent_invalid', '없는 토큰');
select public.register_member('1.1', current_setting('test.tok'));
select test.eq((public.my_sharing_status() ->> 'minor')::boolean, true, '아이 minor=true');
select test.eq(public.my_sharing_status() ->> 'minor_until',
               to_char(private_minor_until.v, 'YYYY-MM-DD'), 'minor_until 문자열')
from (select (date_trunc('month', current_date - interval '10 years') + interval '14 years 1 month')::date as v) private_minor_until;
select test.eq(public.my_sharing_status() ->> 'guardian_email_masked', 'g***@e***.com', '아이 상태에 가린 보호자 이메일');
select test.eq((public.my_sharing_status() ->> 'consent_ok')::boolean, true, '아이 consent_ok');
select test.admin();
select test.ok(exists (select 1 from private.guardian_consents g
                       where g.child_id = test.uid('kid1') and g.guardian_email_hash = private.email_hash('guard1@example.com')
                         and g.consent_version = 'guardian-1' and g.withdrawn_at is null), '동의 기록');
select test.ok(not exists (select 1 from private.guardian_tokens where guardian_id = test.uid('guard1')), '토큰 삭제됨');
select test.ok(not exists (select 1 from auth.users where id = test.uid('guard1')), '보호자 임시 계정 삭제됨');
-- 재사용 → consent_invalid
select test.user('kid2');
select test.login('kid2');
select test.throws(format('select public.register_member(%L, %L)', '1.1', current_setting('test.tok')),
                   'consent_invalid', '토큰 재사용');

-- 만료된 토큰
select test.admin();
insert into auth.users (id, email, raw_user_meta_data)
values (test.uid('guard2'), 'guard2@example.com', '{"guardian_only": true}');
select test.login('guard2');
select set_config('test.tok2', public.create_guardian_consent(to_char(current_date - interval '9 years', 'YYYY-MM'), 'guardian-1'), true);
select test.admin();
update private.guardian_tokens set expires_at = now() - interval '1 second' where guardian_id = test.uid('guard2');
select test.login('kid2');
select test.throws(format('select public.register_member(%L, %L)', '1.1', current_setting('test.tok2')),
                   'consent_invalid', '만료된 토큰');
select test.admin();
select test.ok(not exists (select 1 from private.member_status where user_id = test.uid('kid2')), '만료 토큰으로 가입 안 됨');

-- 아이 이메일 = 보호자 이메일 → guardian_same_email (대소문자 무시)
insert into auth.users (id, email, raw_user_meta_data)
values (test.uid('guard3'), 'KID2@Example.com', '{"guardian_only": true}');
select test.login('guard3');
select set_config('test.tok3', public.create_guardian_consent(to_char(current_date - interval '9 years', 'YYYY-MM'), 'guardian-1'), true);
select test.login('kid2');
select test.throws(format('select public.register_member(%L, %L)', '1.1', current_setting('test.tok3')),
                   'guardian_same_email', '같은 이메일');

-- 미성년 회원이 보호자 → guardian_is_minor
select test.member('minorg', (current_date + 100));
select test.login('minorg');
select test.throws($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1')$$,
                   'guardian_is_minor', '미성년 보호자');

-- 하루 6번째 토큰 → rate_limited
select test.admin();
insert into auth.users (id, email, raw_user_meta_data)
values (test.uid('guard4'), 'guard4@example.com', '{"guardian_only": true}');
select test.login('guard4');
select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1')
from generate_series(1, 5);
select test.throws($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1')$$,
                   'rate_limited', '6번째 토큰');

-- 이미 회원인 보호자는 토큰을 써도 계정이 남음
select test.member('parentm');
update auth.users set raw_user_meta_data = '{"guardian_only": true}' where id = test.uid('parentm');
select test.login('parentm');
select set_config('test.tok5', public.create_guardian_consent(to_char(current_date - interval '8 years', 'YYYY-MM'), 'guardian-1'), true);
select test.user('kid5');
select test.login('kid5');
select public.register_member('1.1', current_setting('test.tok5'));
select test.admin();
select test.ok(exists (select 1 from auth.users where id = test.uid('parentm')), '회원인 보호자 계정은 남음');
select test.ok(exists (select 1 from private.member_status where user_id = test.uid('kid5') and minor_until > current_date),
               'kid5 미성년 가입');

-- 5) minors_enabled = 'off'
insert into auth.users (id, email, raw_user_meta_data)
values (test.uid('guard6'), 'guard6@example.com', '{"guardian_only": true}');
select test.login('guard6');
select set_config('test.tok6', public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1'), true);
select test.admin();
update private.settings set value = 'off' where key = 'minors_enabled';
select test.login('guard6');
select test.throws($$select public.create_guardian_consent(to_char(current_date - interval '10 years', 'YYYY-MM'), 'guardian-1')$$,
                   'minors_closed', '스위치 꺼짐: 보호자 동의');
select test.user('kid6');
select test.login('kid6');
select test.throws(format('select public.register_member(%L, %L)', '1.1', current_setting('test.tok6')),
                   'minors_closed', '스위치 꺼짐: 토큰 가입');
select public.register_member('1.1');   -- 토큰 없는 가입은 됨
select test.eq((public.my_sharing_status() ->> 'registered')::boolean, true, '스위치 꺼져도 어른 가입');
select test.admin();
update private.settings set value = 'on' where key = 'minors_enabled';

-- 6) 동의 철회: 쓰기 막힘 + 아이 글이 남에게 안 보임
select test.member('kidw', (current_date + 200));
select test.member('frw');
select test.befriend('kidw', 'frw');
select test.post('kidw', 'friends') as p \gset kidw_
select test.login('frw');
select test.ok(test.feed_has(:'kidw_p'), '철회 전 친구가 아이 글을 봄');
select test.admin();
update private.guardian_consents set withdrawn_at = now() where child_id = test.uid('kidw');
select test.login('frw');
select test.ok(not test.feed_has(:'kidw_p'), '철회 후 아이 글 안 보임');
select test.login('kidw');
select test.throws($$select public.create_post('g2', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'consent_withdrawn', '철회 후 쓰기');
select test.throws($$select public.get_feed('all')$$, 'consent_withdrawn', '철회 후 읽기');
select test.eq((public.my_sharing_status() ->> 'consent_ok')::boolean, false, '철회 후 consent_ok=false');
-- 그래도 내 글은 지울 수 있음
select test.ok(public.delete_post(:'kidw_p') like test.uid('kidw')::text || '/%', '철회 후 내 글 지우기');
-- 제한이 풀린 날이 지나도 철회된 동의는 계속 막음 (보호자가 철회하면 바로 멈춤)
select test.admin();
update private.member_status set minor_until = current_date where user_id = test.uid('kidw');
select test.login('kidw');
select test.throws($$select public.get_feed('mine')$$, 'consent_withdrawn', '제한 풀린 뒤에도 철회면 읽기 막힘');
select test.eq((public.my_sharing_status() ->> 'consent_ok')::boolean, false, '제한 풀린 뒤에도 철회면 consent_ok=false');
-- 철회 기록이 없으면 제한이 풀린 날 이후에는 동의 없이도 됨
select test.admin();
delete from private.guardian_consents where child_id = test.uid('kidw');
select test.login('kidw');
select test.eq((select count(*)::int from public.get_feed('mine')), 0, '제한 풀린 뒤 읽기');

-- 7) 정지: 읽기·쓰기 막힘, 지우기·차단·탈퇴는 됨
select test.member('susp');
select test.member('other1');
select test.post('susp', 'public') as p \gset susp_
update private.member_status set suspended_until = now() + interval '7 days', suspend_reason = '시험'
where user_id = test.uid('susp');
select test.login('susp');
select test.throws($$select public.get_feed('all')$$, 'suspended', '정지: 읽기');
select test.throws($$select public.create_post('g3', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'suspended', '정지: 쓰기');
select test.throws($$select public.set_reaction(gen_random_uuid(), 'like')$$, 'suspended', '정지: 반응');
select test.ok(public.my_sharing_status() ->> 'suspended_until' ~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$',
               '정지 끝 시각 ISO');
select test.ok(public.delete_post(:'susp_p') is not null, '정지 중 글 지우기');
select public.block_user(test.uid('other1'));
select test.admin();
select test.ok(exists (select 1 from public.blocks where blocker_id = test.uid('susp')), '정지 중 차단');
update private.member_status set suspended_until = 'infinity' where user_id = test.uid('susp');
select test.login('susp');
select test.eq(public.my_sharing_status() ->> 'suspended_until', 'infinity', '영구 정지 표시');
select public.delete_my_account();
select test.admin();
select test.ok(not exists (select 1 from auth.users where id = test.uid('susp')), '정지 중 탈퇴');
-- 정지가 끝나면 다시 됨
update private.member_status set suspended_until = now() - interval '1 second' where user_id = test.uid('other1');
select test.login('other1');
select test.eq(public.my_sharing_status() ->> 'suspended_until', null::text, '끝난 정지는 null');
select test.eq((select count(*)::int from public.get_feed('all')), 0, '정지 끝난 뒤 읽기');

-- 8) 약관이 바뀌면 accept_terms 전까지 쓰기·읽기 막힘
select test.member('terms1');
select test.admin();
update private.settings set value = '1.2' where key = 'terms_version';
select test.login('terms1');
select test.throws($$select public.create_team('우리팀')$$, 'terms_outdated', '낡은 약관: 쓰기');
select test.throws($$select public.get_feed('all')$$, 'terms_outdated', '낡은 약관: 읽기');
select test.eq((public.my_sharing_status() ->> 'terms_ok')::boolean, false, 'terms_ok=false');
select test.throws($$select public.accept_terms('1.1')$$, 'app_outdated', '옛 버전으로 동의');
select public.accept_terms('1.2');
select test.eq((public.my_sharing_status() ->> 'terms_ok')::boolean, true, '다시 동의 후 terms_ok');
select test.ok((select count(*) from public.create_team('우리팀')) = 1, '다시 동의 후 쓰기');
-- 새 가입도 새 버전만
select test.user('terms2');
select test.login('terms2');
select test.throws($$select public.register_member('1.1')$$, 'app_outdated', '옛 버전으로 가입');
select public.register_member('1.2');
rollback;
