-- 03 프로필: 가입 확인 트리거, 내 것만 보기, 닉네임 규칙, 금칙어
begin;
select test.admin();

-- 1) 나눔 가입(member_status) 없이 프로필 넣기 → not_registered (관리자로 넣어도 트리거가 막음)
select test.user('p_unreg');
select test.login('p_unreg');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'p_unreg', '드럼')$$,
                   'not_registered', '가입 전 프로필 넣기');
select test.admin();
select test.throws($$insert into public.profiles (id, nickname, instrument) values (test.uid('p_unreg'), 'p_unreg', '드럼')$$,
                   'not_registered', '관리자도 가입 전 프로필 못 넣음');

-- 2) 가입 후에는 넣을 수 있고, 남의 id 로는 못 넣음 (RLS, 그 사람이 가입했어도)
select test.user('pa');
select test.user('pb');
select test.login('pb');
select public.register_member('1.1');
select test.login('pa');
select public.register_member('1.1');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (test.uid('pb'), 'fake_b', '드럼')$$,
                   '42501', '남의 id 로 프로필');
insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'Kim_A', '베이스 기타');
select test.eq((select nickname from public.profiles where id = auth.uid()), 'Kim_A', '내 프로필은 보임');
select test.login('pb');

-- 3) B 는 A 의 프로필을 못 봄 (0줄), 전체 목록도 내 것만
select test.eq((select count(*)::int from public.profiles where id = test.uid('pa')), 0, 'B 가 A 프로필 SELECT');
select test.eq((select count(*)::int from public.profiles), 0, 'B 는 아직 프로필 없음 → 0줄');
-- 대소문자 무시 유일성 (Kim_A 와 kim_a 는 같음): B 가 A 의 닉네임을 못 봐도 막힘
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'kim_a', '드럼')$$,
                   '23505', '대소문자만 다른 닉네임');
-- 닉네임 형식 (한글·영문·숫자·밑줄 2~12자)
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'a', '드럼')$$,
                   '23514', '1글자 닉네임');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'abcdefghijklm', '드럼')$$,
                   '23514', '13글자 닉네임');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'a b', '드럼')$$,
                   '23514', '빈칸 닉네임');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'nick!', '드럼')$$,
                   '23514', '기호 닉네임');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), '정상', '  ')$$,
                   '23514', '빈 악기');
-- 금칙어 닉네임 → text_not_allowed (모양을 바꿔도: 대소문자·밑줄)
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), '운영자', '드럼')$$,
                   'text_not_allowed', '금칙어 닉네임');
select test.throws($$insert into public.profiles (id, nickname, instrument) values (auth.uid(), '진짜_관리자_1', '드럼')$$,
                   'text_not_allowed', '금칙어가 들어간 닉네임');
insert into public.profiles (id, nickname, instrument) values (auth.uid(), '피아노_B', '피아노');
select test.eq((select count(*)::int from public.profiles), 1, 'B 는 내 프로필 1줄만');
-- 고칠 때도 금칙어 검사
select test.throws($$update public.profiles set nickname = '관리자' where id = auth.uid()$$,
                   'text_not_allowed', '닉네임을 금칙어로 고치기');
-- 남의 프로필 고치기 → 0줄 (RLS)
update public.profiles set nickname = 'hacked' where id = test.uid('pa');
-- 지우기 권한 없음
select test.throws($$delete from public.profiles where id = auth.uid()$$, '42501', '프로필 직접 지우기');
select test.admin();
select test.eq((select nickname from public.profiles where id = test.uid('pa')), 'Kim_A', 'A 닉네임 그대로');

-- 4) 링크 같은 닉네임은 형식에서 걸림 (점이 안 됨)
select test.login('pb');
select test.throws($$update public.profiles set nickname = 'x.com' where id = auth.uid()$$,
                   '23514', '점 들어간 닉네임');

-- 5) 1.0 의 "모두 볼 수 있음" 정책은 없음
select test.admin();
select test.eq((select string_agg(policyname, ',' order by policyname) from pg_policies
                where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'),
               '내 프로필만 볼 수 있음', 'profiles 보기 정책 하나');
rollback;
