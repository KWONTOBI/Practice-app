-- 12 다시 실행해도 안전한지: run.sh 가 마이그레이션 전체를 두 번, 그다음 000 만 한 번 더 실행한 상태에서 검사
begin;
select test.admin();

-- 1) profiles 보기 정책은 "내 프로필만 볼 수 있음" 하나뿐 (1.0 의 "모두 볼 수 있음" 이 되살아나지 않음)
select test.eq((select string_agg(policyname || ':' || cmd || ':' || array_to_string(roles, ','), ' / ' order by policyname)
                from pg_policies where schemaname = 'public' and tablename = 'profiles'),
               '내 프로필만 고칠 수 있음:UPDATE:authenticated / 내 프로필만 만들 수 있음:INSERT:authenticated / 내 프로필만 볼 수 있음:SELECT:authenticated',
               'profiles 정책 3개');
select test.eq((select qual from pg_policies where schemaname = 'public' and tablename = 'profiles' and cmd = 'SELECT'),
               '(( SELECT auth.uid() AS uid) = id)', '보기 정책은 내 것만');

-- 2) profiles_guard 트리거가 그대로 있음 (정책이 아니라 트리거라 000 을 다시 실행해도 안 풀림)
select test.eq((select count(*)::int from pg_trigger
                where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_guard' and tgenabled = 'O'), 1, 'profiles_guard 있음');
select test.eq((select tgfoid::regproc::text from pg_trigger where tgrelid = 'public.profiles'::regclass and tgname = 'profiles_guard'),
               'private.profiles_guard', 'profiles_guard 는 private 함수');
-- 트리거·정책·권한이 하나씩만 (두 번 실행해도 겹치지 않음)
select test.eq((select count(*)::int from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal), 1, 'auth.users 트리거 1개');
select test.eq((select count(*)::int from pg_trigger where tgrelid = 'public.reactions'::regclass and not tgisinternal), 1, 'reactions 트리거 1개');
select test.eq((select count(*)::int from pg_trigger where tgrelid = 'public.reports'::regclass and not tgisinternal), 1, 'reports 트리거 1개');
select test.eq((select count(*)::int from pg_trigger where tgrelid = 'public.profiles'::regclass and not tgisinternal), 2, 'profiles 트리거 2개 (touch + guard)');
select test.eq((select count(*)::int from storage.buckets where id in ('recordings', 'avatars')), 2, '버킷 2개');
select test.eq((select string_agg(key || '=' || value, ',' order by key) from private.settings),
               'consent_version=guardian-1,minors_enabled=on,report_hide_threshold=3,terms_version=1.1', '설정값 그대로');
select test.eq((select count(*)::int from private.banned_terms where how = 'loose'), 2, '사칭 막는 금칙어 씨앗 2개 (중복 없음)');

-- 3) delete_my_account: 1.1 에러 코드 not_signed_in (anon 이 아니라 claims 없는 authenticated)
set local role authenticated;
select test.throws('select public.delete_my_account()', 'not_signed_in', 'claims 없는 authenticated 의 탈퇴');
select test.admin();
select test.ok(has_function_privilege('authenticated', 'public.delete_my_account()', 'EXECUTE')
               and not has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE'), 'delete_my_account 권한');
-- 000 이 profiles 권한을 다시 줘도 1.1 범위(select·insert·update)를 넘지 않음
select test.ok(not has_table_privilege('authenticated', 'public.profiles', 'DELETE')
               and not has_table_privilege('anon', 'public.profiles', 'SELECT'), 'profiles 권한 그대로');
select test.ok(not has_function_privilege('authenticated', 'public.touch_updated_at()', 'EXECUTE'), 'touch_updated_at 실행 권한 없음');

-- 4) 다시 실행한 뒤에도 처음부터 끝까지 흐름이 됨 (가입 → 프로필 → 글 → 남이 봄)
select test.user('rr_a');
select test.user('rr_b');
select test.login('rr_a');
select public.register_member('1.1');
insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'rr_a', '드럼');
select test.login('rr_b');
select public.register_member('1.1');
insert into public.profiles (id, nickname, instrument) values (auth.uid(), 'rr_b', '보컬');
select test.post('rr_a', 'public') as p \gset rr_
select test.login('rr_b');
select test.ok(test.feed_has(:'rr_p'), '다시 실행한 뒤에도 피드');
select test.eq((select count(*)::int from public.profiles), 1, '남의 프로필은 여전히 안 보임');
rollback;
