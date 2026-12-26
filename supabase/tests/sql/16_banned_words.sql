-- 16 금칙어 목록(20261226000100)과 비교하는 방법 5가지(loose·part·word·allow·off).
--    ⚠️ 막히는지 보려고 욕설이 그대로 적혀 있음. 새 낱말을 넣거나 뺄 때는 아래 "막히면 안 되는 제목"에도 비슷한 말을 더할 것
begin;
select test.admin();

-- 1) 낱말 다듬기 (norm_words): 전각·기호·숫자·한 글자씩 띄어 쓰기
select test.eq(private.norm_words('  Ｆ.U c-k  You!! '), 'fuck you', '한 글자씩 띄어 쓴 영어는 붙임');
select test.eq(private.norm_words('씨 발'), '씨발', '한 글자씩 띄어 쓴 한글은 붙임');
select test.eq(private.norm_words('날씨 발라드 2번'), '날씨 발라드 번', '보통 낱말은 그대로');
select test.eq(private.norm_words('ㅅㅣ발'), '시발', '자모를 섞어 쓴 것도 같은 모양');
select test.eq(private.norm_words(E'ca\u0301fe हिंदी'), private.norm_words('cáfe हिंदी'), '악센트 모양 통일, 힌디어 모음은 그대로');
select test.eq(private.norm_words('🎸 ... 123'), '', '글자가 없으면 빈칸');
select test.eq(private.norm_words(null), '', 'null');

-- 2) 목록 자체: 모두 다듬어진 모양, 예외가 금칙어와 겹치지 않음, 나라마다 들어 있음
select test.ok(bool_and(term = private.norm_words(term)), '목록은 모두 다듬어진 모양') from private.banned_terms where how <> 'loose';
select test.ok(count(*) > 900, '목록 개수: ' || count(*)) from private.banned_terms where how in ('part', 'word');
select test.eq((select string_agg(a.term, ', ') from private.banned_terms a where a.how = 'allow'
                and exists (select 1 from private.banned_terms b where b.how = 'part' and position(a.term in b.term) > 0)), null,
               '예외가 금칙어를 통째로 지우지 않음');
select test.eq((select string_agg(b.term, ', ') from private.banned_terms b where b.how in ('part', 'word')
                and not exists (select 1 from private.find_banned(b.term))), null, '금칙어는 그대로 쓰면 모두 걸림');

-- 3) 막히면 안 되는 제목 (음악 용어·곡·밴드 이름·보통 말)
create temp table ok_titles (s text) on commit drop;
insert into ok_titles values
  ('매일 베이스 연습'), ('매일베이스 연습하기'), ('Push It'), ('Bass hit practice'), ('날씨 발라드'),
  ('김민수씨발표회 준비'), ('솜씨발휘'), ('새끼손가락 스트레칭'), ('노이즈 게이트 세팅'), ('해 보지 않은 곡'),
  ('안 해보지 않았어'), ('잠자지 않고 연습'), ('오늘또라이브'), ('왼쪽바리톤 색소폰'), ('시발점'),
  ('개 2마리 노래'), ('엘튼 존 나의 노래'), ('Bitches Brew'), ('Never Mind the Bollocks'), ('Sex Machine'),
  ('Sex Pistols - Anarchy'), ('섹스 피스톨즈'), ('미들섹스 타임즈'), ('Rape Me'), ('Cum Sancto Spiritu'),
  ('F-A-G-A riff'), ('Allegro con brio'), ('Corno inglese solo'), ('Fagott Konzert'), ('Fagotto concerto'),
  ('bocchino esercizio'), ('La Polla Records'), ('Zigeunerweisen'), ('Mongo Santamaria'), ('Les Troyens / Troia'),
  ('Le petit nègre - Debussy'), ('Le petit negre'), ('Bamboula Gottschalk'), ('Le baiser de la fée'), ('pijpen orgel'),
  ('Suka Duka'), ('Anjing Kecil'), ('asu no uta'), ('Lauda Sion'), ('Lund University choir'),
  ('Randy Rhoads'), ('Wenig Gain'), ('Scunthorpe blues'), ('fingering drill'), ('finger tapping'),
  ('class A tube amp'), ('assassin tango'), ('cockatoo'), ('Dick Dale - Misirlou'), ('Dickie Betts'),
  ('Moby Dick solo'), ('Analogue synth'), ('Rachmaninoff'), ('What''s New Pussycat'), ('Shiitake'),
  ('Mishit practice'), ('Ritardando / retard'), ('Hang you up'), ('kill bill theme'), ('колебания струны'),
  ('икебана'), ('команда'), ('скипидар'), ('употреблять медиатор'), ('страхуй'),
  ('Херсон'), ('подстрахуйте'), ('Мандолина соло'), ('абракадабра'), ('パチンコの歌'),
  ('ポルノグラフィティ - アゲハ蝶'), ('シネマ音楽'), ('弾きちがい練習'), ('聞きちがい'), ('行きちがい'),
  ('途中出し'), ('ヘタクソ女子バンド'), ('下手くそ野郎の練習'), ('ランチョン公演'), ('死ね死ね団のテーマ'),
  ('必死に練習'), ('特色情歌'), ('几把吉他'), ('叫做爱情'), ('出口交易'),
  ('复杂种类'), ('部落民谣'), ('心智障碍者音乐会'), ('巴黎 小鸡巴士'), ('安东尼哥哥'),
  ('หีบเพลงชัก'), ('ครูหีบเพลง'), ('โหดเหี้ยม'), ('สัดส่วนจังหวะ'), ('แม่งานดนตรี'),
  ('อีกตัวอย่าง'), ('ดอกไม้'), ('Estudio de bocetos'), ('abocetar'), ('circuntornar'),
  ('Déconnasser'), ('stronzio'), ('interimjob'), ('Schlamperei'), ('Kut (shaman music)'),
  ('TMD stretch'), ('cunto'), ('La vagabunda'), ('el gat negre'), ('छक्का'),
  ('oefenruimte huren'), ('Boquete Jazz Festival');
select test.eq((select string_agg(s || ' ← ' || b.term, ' / ') from ok_titles, private.find_banned(s) b), null, '멀쩡한 제목 ' || count(*) || '개 통과') from ok_titles;

-- 4) 막혀야 하는 제목
create temp table bad_titles (s text) on commit drop;
insert into bad_titles values
  ('씨발'), ('씨 발'), ('씨.발 연습'), ('ㅅㅂ'), ('ㅅ ㅂ'),
  ('시발'), ('개새끼들'), ('병신 같은 곡'), ('f u c k'), ('f.u.c.k you'),
  ('FUCKING hard'), ('ｆｕｃｋ'), ('motherfucker'), ('you nigger'), ('son of a bitch'),
  ('Kill yourself'), ('c u n t'), ('死ね'), ('くそ野郎'), ('キチガイ'),
  ('操你妈'), ('傻 逼'), ('去死吧'), ('hijo de puta'), ('Hijueputa'),
  ('CABRÓN'), ('vete a la verga'), ('нахуй'), ('Хуй тебе'), ('ебаный'),
  ('сука'), ('пидарас'), ('caralho'), ('vai tomar no cu'), ('मादरचोद'),
  ('madarchod'), ('भोसड़ी के'), ('arschloch'), ('Fick dich'), ('Scheiße'),
  ('enculé'), ('va te faire foutre'), ('fils de pute'), ('klootzak'), ('krijg kanker'),
  ('vaffanculo'), ('stronzo'), ('porco dio'), ('kontol'), ('anjing lu'),
  ('ควย'), ('ไอ้สัตว์'), ('เหี้ย'), ('운영자'), ('관 리 자');
select test.eq((select string_agg(s, ' / ') from bad_titles where not exists (select 1 from private.find_banned(s))), null,
               '욕설·사칭 ' || count(*) || '개 막힘') from bad_titles;

-- 5) 넣기·바꾸기·끄기 (운영 함수). 목록 파일을 다시 실행해도 꺼 둔 것은 그대로 (on conflict do nothing)
select private.mod_add_banned_term('바나나킥', 'part');
select private.mod_add_banned_term('Zork', 'word');
select test.eq((select string_agg(term || ':' || how, ',') from private.find_banned('내바나나킥이야 zork!')), '바나나킥:part,zork:word', 'part·word 넣기');
select test.ok(not exists (select 1 from private.find_banned('zorkestra')), 'word 는 다른 낱말 속은 안 막음');
select private.mod_add_banned_term('내 바나나킥', 'allow');
select test.ok(not exists (select 1 from private.find_banned('내 바나나킥')), 'allow 는 막지 않음');
select test.ok(exists (select 1 from private.find_banned('네 바나나킥')), 'allow 가 아닌 말은 그대로 막음');
select private.mod_add_banned_term('바나나킥', 'off');
select test.ok(not exists (select 1 from private.find_banned('네 바나나킥')), 'off 는 꺼짐');
insert into private.banned_terms (term, how) values ('바나나킥', 'part') on conflict (term) do nothing;
select test.eq((select how from private.banned_terms where term = '바나나킥'), 'off', '다시 넣어도 꺼 둔 것은 그대로');
select test.throws($$select private.mod_add_banned_term('x', 'word')$$, 'invalid_input', '영어 한 글자는 못 넣음');
select test.throws($$select private.mod_add_banned_term('낱말', '아무거나')$$, 'invalid_input', '없는 방법');
select test.throws($$select private.mod_add_banned_term('낱말', null)$$, 'invalid_input', '방법 null');
select test.throws($$select private.mod_add_banned_term('...', 'part')$$, 'invalid_input', '글자가 없는 낱말');

-- 6) 앱에서: 제목·팀 이름·닉네임에 쓰면 거절, 음악 제목은 됨. 목록과 찾는 함수는 앱이 못 봄
select test.member('bw_a');
select test.login('bw_a');
select test.throws($$select public.create_post('b1', '씨 발 연습', '곡', '{}', '드럼', current_date, 'friends', null, 'm4a', 60)$$, 'text_not_allowed', '제목');
select test.throws($$select public.create_post('b2', '연습', '곡', '{"artist":"fucking band"}', '드럼', current_date, 'friends', null, 'm4a', 60)$$, 'text_not_allowed', '상세값');
select test.throws($$select public.create_team('병신들')$$, 'text_not_allowed', '팀 이름');
select test.throws($$update public.profiles set nickname = 'fuck_you' where id = auth.uid()$$, 'text_not_allowed', '닉네임');
select test.ok((select post_id is not null from public.create_post('b3', '매일 베이스: Push It', '곡', '{"artist":"Miles Davis - Bitches Brew"}', '드럼', current_date, 'friends', null, 'm4a', 60)),
               '음악 제목은 올라감');
select test.throws('select * from private.banned_terms', '42501', '목록 직접 보기');
select test.throws($$select * from private.find_banned('x')$$, '42501', 'find_banned 직접 실행');
select test.throws($$select private.norm_words('x')$$, '42501', 'norm_words 직접 실행');
rollback;
