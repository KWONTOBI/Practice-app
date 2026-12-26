-- 04 글 만들기·녹음 저장소
begin;
select test.admin();
select test.member('wa');
select test.member('wb');
select test.member('wkid', current_date + 300);
select test.team('wb', array['wkid']) as t \gset wteam_

-- 1) invalid_input 경우 전부
select test.login('wa');
create temp table bad_inputs (label text, args text) on commit drop;
insert into bad_inputs values
  ('긴 제목 61자',        $$'g1', repeat('가', 61), '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('빈 제목',             $$'g1', '   ', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('제어 문자 제목',      $$'g1', E'줄\n바꿈', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('틀린 종류',           $$'g1', '제목', '노래', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('종류 null',           $$'g1', '제목', null, '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('틀린 상세 키',        $$'g1', '제목', '곡', '{"book":"x"}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('기타에 상세 키',      $$'g1', '제목', '기타', '{"song":"x"}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('상세 값 101자',       $$'g1', '제목', '곡', jsonb_build_object('song', repeat('a', 101)), '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('상세 값 숫자',        $$'g1', '제목', '곡', '{"song":1}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('상세 빈 문자열',      $$'g1', '제목', '곡', '{"song":""}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('상세가 배열',         $$'g1', '제목', '곡', '[]', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('릭 lickFrom 없음',    $$'g1', '제목', '릭', '{"book":"x"}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('릭 교재인데 song',    $$'g1', '제목', '릭', '{"lickFrom":"교재","song":"x"}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('미래 날짜',           $$'g1', '제목', '곡', '{}', '드럼', current_date + 2, 'friends', null, 'm4a', 10$$),
  ('너무 옛날 날짜',      $$'g1', '제목', '곡', '{}', '드럼', current_date - 400, 'friends', null, 'm4a', 10$$),
  ('날짜 null',           $$'g1', '제목', '곡', '{}', '드럼', null, 'friends', null, 'm4a', 10$$),
  ('틀린 ext',            $$'g1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'mp3', 10$$),
  ('friends 인데 team_id', $$'g1', '제목', '곡', '{}', '드럼', current_date, 'friends', gen_random_uuid(), 'm4a', 10$$),
  ('public 인데 team_id', $$'g1', '제목', '곡', '{}', '드럼', current_date, 'public', gen_random_uuid(), 'm4a', 10$$),
  ('틀린 범위',           $$'g1', '제목', '곡', '{}', '드럼', current_date, 'private', null, 'm4a', 10$$),
  ('길이 0초',            $$'g1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 0$$),
  ('길이 901초',          $$'g1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 901$$),
  ('악기 빈칸',           $$'g1', '제목', '곡', '{}', '  ', current_date, 'friends', null, 'm4a', 10$$),
  ('악기 21자',           $$'g1', '제목', '곡', '{}', repeat('a', 21), current_date, 'friends', null, 'm4a', 10$$),
  ('목표 id 모양',        $$'g/1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('목표 id 65자',        $$repeat('a', 65), '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$),
  ('목표 id null',        $$null, '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10$$);
select test.throws('select public.create_post(' || args || ')', 'invalid_input', label) from bad_inputs;
select test.eq((select count(*)::int from public.get_feed('mine')), 0, '잘못된 입력으로는 아무것도 안 생김');

-- 2) details = {} 는 모든 종류에서 성공, 종류별 올바른 상세도 성공
select test.no_error(format($$select public.create_post(%L, '제목', %L, '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                            'empty_' || n, t), '{} 성공: ' || t)
from unnest(array['교재', '앨범', '곡', '릭', '기타']) with ordinality as x(t, n);
select test.no_error($$select public.create_post('d1', '제목', '릭', '{"lickFrom":"곡","artist":"a","song":"b"}', '드럼', current_date, 'friends', null, 'webm', null)$$,
                     '릭(곡) 상세');
select test.no_error($$select public.create_post('d2', '제목', '교재', '{"book":"a","bookPart":"p.3"}', '드럼', current_date - 366, 'friends', null, 'm4a', 900)$$,
                     '교재 상세 + 366일 전 + 900초');
select test.no_error($$select public.create_post('d3', '제목', '곡', '{}', '드럼', current_date + 1, 'friends', null, 'm4a', 1)$$,
                     '내일 날짜(시간대 차이) 허용');
select test.reset_rates();

-- 3) team_required, not_team_member, minor_public_not_allowed
select test.login('wa');
select test.throws($$select public.create_post('t1', '제목', '곡', '{}', '드럼', current_date, 'team', null, 'm4a', 10)$$,
                   'team_required', 'team 인데 팀 없음');
select test.throws(format($$select public.create_post('t1', '제목', '곡', '{}', '드럼', current_date, 'team', %L, 'm4a', 10)$$, :'wteam_t'),
                   'not_team_member', '내 팀 아님');
select test.login('wkid');
select test.throws($$select public.create_post('k1', '제목', '곡', '{}', '드럼', current_date, 'public', null, 'm4a', 10)$$,
                   'minor_public_not_allowed', '미성년 public');
select test.no_error(format($$select public.create_post('k2', '제목', '곡', '{}', '드럼', current_date, 'team', %L, 'm4a', 10)$$, :'wteam_t'),
                     '미성년 team 글');
select * from public.create_post('k3', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset k3_
select test.throws(format($$select public.update_post_audience(%L, 'public', null)$$, :'k3_post_id'),
                   'minor_public_not_allowed', '미성년 범위를 public 으로');
select test.throws(format($$select public.update_post_audience(%L, 'team', null)$$, :'k3_post_id'), 'team_required', '범위 team 인데 팀 없음');
select test.login('wa');
select test.throws(format($$select public.update_post_audience(%L, 'friends', null)$$, :'k3_post_id'), 'not_found', '남의 글 범위 바꾸기');
select test.reset_rates();

-- 4) text_not_allowed (제목·상세 값), 비슷하지만 괜찮은 글자는 통과
select test.login('wa');
select test.throws(format($$select public.create_post('x1', %L, '기타', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$, t),
                   'text_not_allowed', '거절: ' || t)
from unnest(array['x.com 공부', 'abc.io', 'https://a.b', 'a@b.com', '010-1234-5678', 'WWW.naver', '01012345678',
                  'ABC.KR 연습', '운영자 공지']) t;
select test.throws($$select public.create_post('x2', '제목', '곡', '{"song":"youtube.com 영상"}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'text_not_allowed', '상세 값에 링크');
select test.no_error(format($$select public.create_post(%L, %L, '기타', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$, 'ok' || n, t),
                     '통과: ' || t)
from unnest(array['x.comic 연습', 'Op.10 No.4', '3.5배 느리게', '120 bpm 연습']) with ordinality as x(t, n);
select test.reset_rates();

-- 5) 하루 10개, 11번째 rate_limited (초안 재사용은 안 셈)
select test.login('wb');
select public.create_post('r' || n, '제목', '기타', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)
from generate_series(1, 10) n;
select test.no_error($$select public.create_post('r1', '새 제목', '기타', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                     '초안 재사용은 횟수 안 씀');
select test.throws($$select public.create_post('r11', '제목', '기타', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'rate_limited', '11번째 글');
select test.reset_rates();

-- 6) 같은 client_goal_id → 같은 id, 제목은 새 값. ready 뒤엔 already_shared. 파일 형식이 바뀌면 새 초안
select test.login('wa');
select * from public.create_post('same', '처음 제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset s1_
select * from public.create_post('same', '바뀐 제목', '앨범', '{"album":"a"}', '피아노', current_date, 'public', null, 'm4a', 20) \gset s2_
select test.eq(:'s2_post_id'::uuid, :'s1_post_id'::uuid, '초안 재사용: 같은 id');
select test.eq(:'s2_audio_path'::text, :'s1_audio_path'::text, '초안 재사용: 같은 경로');
select test.eq(:'s1_audio_path', test.uid('wa')::text || '/' || :'s1_post_id' || '.m4a', '경로 = 내 id/글 id.ext');
select test.admin();
select test.eq((select title || '|' || goal_type || '|' || visibility || '|' || instrument || '|' || duration_sec
                from public.posts where id = :'s1_post_id'), '바뀐 제목|앨범|public|피아노|20', '초안 내용이 새 값');
select test.eq((select count(*)::int from public.posts where author_id = test.uid('wa') and client_goal_id = 'same'), 1, '1줄');
select test.login('wa');
select * from public.create_post('same', '웹 녹음', '곡', '{}', '드럼', current_date, 'friends', null, 'webm', 10) \gset s3_
select test.ok(:'s3_post_id' <> :'s1_post_id' and :'s3_audio_path' like '%.webm', '형식이 바뀌면 새 초안');
select storage_mock.upload('recordings', :'s3_audio_path', 'audio/webm;codecs=opus', 5000);
select public.finish_post(:'s3_post_id');
select test.throws($$select public.create_post('same', '또', '곡', '{}', '드럼', current_date, 'friends', null, 'webm', 10)$$,
                   'already_shared', 'ready 뒤 같은 목표');
select test.admin();
select test.eq((select audio_mime || '|' || audio_bytes from public.posts where id = :'s3_post_id'), 'audio/webm|5000',
               'mime 은 ; 앞까지, 크기 기록');
select test.reset_rates();

-- 7) finish_post: upload_missing, upload_invalid, not_found
select test.login('wa');
select * from public.create_post('f1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset f1_
select test.throws(format('select public.finish_post(%L)', :'f1_post_id'), 'upload_missing', '파일 없음');
select storage_mock.upload('recordings', :'f1_audio_path', 'audio/webm', 1000);   -- m4a 글에 webm 파일
select test.throws(format('select public.finish_post(%L)', :'f1_post_id'), 'upload_invalid', '틀린 mime');
select * from public.create_post('f2', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset f2_
select storage_mock.upload('recordings', :'f2_audio_path', 'audio/x-m4a', 0);
select test.throws(format('select public.finish_post(%L)', :'f2_post_id'), 'upload_invalid', '0바이트 파일');
select * from public.create_post('f3', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset f3_
select storage_mock.upload('recordings', :'f3_audio_path', 'audio/aac', 16777216);
select test.login('wb');
select test.throws(format('select public.finish_post(%L)', :'f3_post_id'), 'not_found', '남의 글 finish');
select test.throws(format('select public.finish_post(%L)', gen_random_uuid()), 'not_found', '없는 글 finish');
select test.login('wa');
select public.finish_post(:'f3_post_id');
select public.finish_post(:'f3_post_id');   -- 두 번 불러도 그대로
select test.ok((select count(*) = 1 from public.get_feed('mine') f where f.id = :'f3_post_id'), '16MiB 정확히는 통과');
-- 메타데이터가 이상하면 upload_invalid (관리자가 흉내)
select * from public.create_post('f4', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset f4_
select storage_mock.upload('recordings', :'f4_audio_path', 'audio/mp4', 100);
select test.admin();
update storage.objects set metadata = '{"mimetype":"audio/mp4","size":"12abc"}' where name = :'f4_audio_path';
select test.login('wa');
select test.throws(format('select public.finish_post(%L)', :'f4_post_id'), 'upload_invalid', '크기가 숫자 아님');
select test.reset_rates();

-- 8) 저장소 넣기 거절
select test.login('wa');
select * from public.create_post('u1', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset u1_
-- 남의 폴더 (wb 의 초안 경로)
select test.login('wb');
select * from public.create_post('u2', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset u2_
select test.login('wa');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$, :'u2_audio_path'),
                   '42501', '남의 폴더(남의 초안)');
-- 내 폴더지만 초안 없는 경로
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$,
                          test.uid('wa')::text || '/' || gen_random_uuid() || '.m4a'), '42501', '초안 없는 경로');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$,
                          test.uid('wa')::text || '/evil.m4a'), '42501', '아무 이름');
-- 다른 버킷
select test.throws(format($$select storage_mock.upload('no_such_bucket', %L, 'audio/mp4', 100)$$, :'u1_audio_path'),
                   'storage_404', '없는 버킷');
-- 허용 안 된 mime, 크기 초과 (API 가 먼저 거절)
select test.throws(format($$select storage_mock.upload('recordings', %L, 'video/mp4', 100)$$, :'u1_audio_path'),
                   'storage_415', '허용 안 된 mime');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 16777217)$$, :'u1_audio_path'),
                   'storage_413', '크기 초과 (16MiB + 1)');
-- 올바른 첫 객체는 됨 → 두 번째 객체(같은 경로)·upsert 는 거절
select storage_mock.upload('recordings', :'u1_audio_path', 'audio/mp4', 100);
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 200)$$, :'u1_audio_path'),
                   '23505', '두 번째 객체(같은 경로)');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 200, true)$$, :'u1_audio_path'),
                   '42501', 'upsert 덮어쓰기');
-- 녹음 바꿔치기(UPDATE)는 0줄
with u as (update storage.objects set metadata = '{"size":1}' where name = :'u1_audio_path' returning 1)
select test.eq((select count(*)::int from u), 0, '객체 UPDATE 0줄');
select test.admin();
select test.eq((select metadata ->> 'size' from storage.objects where name = :'u1_audio_path'), '100', '크기 그대로');
-- ready 뒤에는 (파일을 지우고) 다시 올릴 수 없음
select test.login('wa');
select public.finish_post(:'u1_post_id');
select test.eq(storage_mock.remove('recordings', array[:'u1_audio_path']), 1, '내 파일 지우기');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$, :'u1_audio_path'),
                   '42501', 'ready 뒤 올리기');
-- 24시간 지난 초안
select * from public.create_post('u3', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10) \gset u3_
select test.admin();
update public.posts set created_at = now() - interval '24 hours 1 second' where id = :'u3_post_id';
select test.login('wa');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$, :'u3_audio_path'),
                   '42501', '24시간 지난 초안');
-- 그 초안은 다음 create_post 때 정리됨
select public.create_post('u4', '제목', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 10);
select test.admin();
select test.ok(not exists (select 1 from public.posts where id = :'u3_post_id'), '24시간 지난 초안 정리');
-- 정지되면 초안이 있어도 못 올림
select test.login('wb');
select test.admin();
update private.member_status set suspended_until = now() + interval '1 day' where user_id = test.uid('wb');
select test.login('wb');
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$, :'u2_audio_path'),
                   '42501', '정지 중 올리기');
select test.admin();
update private.member_status set suspended_until = null where user_id = test.uid('wb');
-- anon 은 못 올림
select test.anon();
select test.throws(format($$select storage_mock.upload('recordings', %L, 'audio/mp4', 100)$$, :'u2_audio_path'),
                   '42501', 'anon 올리기');
select test.reset_rates();

-- 9) 남의 객체 지우기 → 0줄 (볼 수 있는 public 글의 파일이어도), 직접 SQL 로 지우기 → 막힘
select test.post('wa', 'public') as p \gset pub_
select test.admin();
select audio_path as pub_path from public.posts where id = :'pub_p' \gset
select test.login('wb');
select test.ok(storage_mock.can_sign('recordings', :'pub_path'), '남의 public 글 파일은 서명 가능');
select test.eq(storage_mock.remove('recordings', array[:'pub_path']), 0, '볼 수 있는 남의 객체 지우기 0줄');
select test.eq(storage_mock.remove('recordings', array[:'f3_audio_path']), 0, '남의 객체 지우기 0줄');
select test.throws(format('delete from storage.objects where name = %L', :'f3_audio_path'),
                   'direct deletion from storage tables is not allowed', 'SQL 로 직접 지우기');
select test.admin();
select test.ok(exists (select 1 from storage.objects where name = :'f3_audio_path'), '남의 객체 그대로');
select test.ok(exists (select 1 from storage.objects where name = :'pub_path'), '남의 public 객체 그대로');

-- 10) delete_post → 경로 → my_orphan_files → 지우기
select test.login('wa');
select test.eq(public.delete_post(:'f3_post_id'), :'f3_audio_path', 'delete_post 가 경로를 돌려줌');
select test.throws(format('select public.delete_post(%L)', :'f3_post_id'), 'not_found', '두 번 지우기');
select test.ok(:'f3_audio_path' in (select public.my_orphan_files()), '고아 파일 목록에 나옴');
select test.ok(:'f2_audio_path' not in (select public.my_orphan_files()), '글이 있는 파일은 안 나옴');
select test.eq(storage_mock.remove('recordings', array(select public.my_orphan_files())), 1, '고아 파일 지우기');
select test.eq((select count(*)::int from public.my_orphan_files()), 0, '고아 파일 없음');
select test.login('wb');
select test.ok(:'f4_audio_path' not in (select public.my_orphan_files()), '남의 고아 파일은 안 나옴');
select test.throws(format('select public.delete_post(%L)', :'f4_post_id'), 'not_found', '남의 글 지우기');

-- 11) 어떤 함수도 protect_delete 를 우회하지 않음 (플래그를 켜는 코드 없음)
select test.admin();
select test.eq((select string_agg(p.oid::regprocedure::text, ', ')
                from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                where n.nspname in ('public', 'private', 'auth')
                  and (p.prosrc ilike '%allow_delete_query%' or p.prosrc ilike '%storage.objects%delete%'
                       or p.prosrc ~* 'delete\s+from\s+storage\.')),
               null::text, 'storage 줄을 지우는 함수');
-- 글을 지워도 파일 줄은 남음 (앱이 저장소 API 로 지움)
select test.login('wa');
select public.delete_post(:'f2_post_id');
select test.admin();
select test.ok(exists (select 1 from storage.objects where name = :'f2_audio_path'), 'delete_post 는 파일 줄을 안 지움');

-- 12) 글 200개 한도 (관리자가 199개 채움)
select test.admin();
select test.ready_post('wb', 'friends') from generate_series(1, 200 - (select count(*)::int from public.posts where author_id = test.uid('wb')));
select test.login('wb');
select test.throws($$select public.create_post('max', '제목', '기타', '{}', '드럼', current_date, 'friends', null, 'm4a', 10)$$,
                   'too_many_posts', '201번째 글');
rollback;
