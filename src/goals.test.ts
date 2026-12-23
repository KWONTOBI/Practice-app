import { parseGoals, validateDetails, cleanDetails, describeGoal, cleanTitle, renameGoal, toDetails, TITLE_MAX, DETAIL_MAX, INSTRUMENTS } from './goals.ts';
import {
  inkInfo, INKS, parseInk, pickInk, rollInk, SECRET_INKS,
  addToBook, champAt, champDue, CHUSEOK, EMPTY_ALBUM, fillAlbum, fillBook, parseStampAlbum, parseStampBook, pickStamp, sectionDone, SEOLLAL, STAMP_SECTIONS,
  stick, toNextChamp, unstick, type StampAlbum,
} from './stamps.ts';
import { daysToGrow, parsePet, petStage, visitPet } from './pet.ts';
import assert from 'node:assert';

// 저장 데이터 불러오기
const ok = { id: '1', title: '릭 #3', type: '릭', instrument: '일렉트릭 기타', visibility: '나만', done: true, date: '2026-12-18' };
assert.deepEqual(parseGoals(null), []);
assert.deepEqual(parseGoals('깨진 데이터{'), []);
assert.deepEqual(parseGoals('{"a":1}'), []);
assert.deepEqual(parseGoals(JSON.stringify([ok])), [ok]);
assert.equal(parseGoals(JSON.stringify([{ ...ok, recordingUri: 'file:///a.m4a' }]))[0].recordingUri, 'file:///a.m4a');
assert.deepEqual(parseGoals(JSON.stringify([ok, { id: 2 }, null, 'x'])), [ok]); // 이상한 항목만 버림
assert.equal(parseGoals(JSON.stringify([{ ...ok, done: 'yes' }]))[0].done, false);
assert.equal(parseGoals(JSON.stringify([{ ...ok, type: '서적' }]))[0].type, '교재'); // 예전 이름 변환
assert.deepEqual(parseGoals(JSON.stringify([{ ...ok, details: { book: '교본', lickFrom: '책', x: 1 } }]))[0].details, { book: '교본' });

// 필수 칸 검사
assert.equal(validateDetails('교재', {}), '교재 이름을 적어 주세요');
assert.equal(validateDetails('교재', { book: '재즈 교본' }), null);
assert.notEqual(validateDetails('앨범', { artist: '아이유' }), null);
assert.equal(validateDetails('앨범', { artist: '아이유', album: 'Palette' }), null);
assert.notEqual(validateDetails('곡', { artist: '아이유' }), null);
assert.equal(validateDetails('곡', { artist: '아이유', song: '밤편지' }), null); // 앨범은 선택
assert.notEqual(validateDetails('릭', {}), null);
assert.notEqual(validateDetails('릭', { lickFrom: '교재' }), null);
assert.equal(validateDetails('릭', { lickFrom: '곡', song: 'Layla' }), null);
assert.equal(validateDetails('기타', {}), null);

// 종류에 맞는 칸만 남김
assert.deepEqual(cleanDetails('교재', { book: ' 교본 ', song: '곡', bookPart: '' }), { book: '교본' });
assert.deepEqual(cleanDetails('릭', { lickFrom: '곡', book: '교본', artist: 'Clapton', song: 'Layla' }),
  { lickFrom: '곡', artist: 'Clapton', song: 'Layla' });
assert.equal(cleanDetails('기타', { book: '교본' }), undefined);

// 카드 설명줄
assert.equal(describeGoal('교재', { book: '재즈 교본', bookPart: '32쪽' }), '『재즈 교본』 32쪽');
assert.equal(describeGoal('곡', { artist: '아이유', song: '밤편지' }), '아이유 · 「밤편지」');
assert.equal(describeGoal('릭', { lickFrom: '곡', artist: 'Clapton', song: 'Layla' }), '출처: 곡 Clapton 「Layla」');
assert.equal(describeGoal('기타'), '');
// 제목 바꾸기
assert.equal(cleanTitle('  호텔  캘리포니아\n 솔로 '), '호텔 캘리포니아 솔로');
assert.equal(cleanTitle('   '), null, '빈 제목은 안 됨');
assert.equal(cleanTitle('가'.repeat(100))!.length, TITLE_MAX, '너무 길면 자름');
{
  const base = parseGoals(JSON.stringify([
    { id: '1', title: '옛 제목', type: '곡', instrument: '일렉트릭 기타', visibility: '나만', date: '2026-12-20', done: true, recordingUri: 'file:///a.m4a' },
    { id: '2', title: '다른 목표', type: '릭', instrument: '베이스', visibility: '모두', date: '2026-12-20' },
  ]));
  assert.equal(base[1].instrument, '베이스 기타', "예전 이름 '베이스'는 '베이스 기타'로");
  assert.equal(parseGoals(JSON.stringify([{ ...ok, instrument: '일렉 기타' }]))[0].instrument, '일렉트릭 기타', "예전 '일렉 기타' → '일렉트릭 기타'");
  assert.deepEqual(INSTRUMENTS.slice(0, 3), ['베이스 기타', '어쿠스틱 기타', '일렉트릭 기타'], '베이스 기타가 맨 앞');
  const renamed = renameGoal(base, '1', ' 새 제목 ');
  assert.equal(renamed[0].title, '새 제목');
  assert.equal(renamed[0].done, true, '도장은 그대로');
  assert.equal(renamed[0].recordingUri, 'file:///a.m4a', '녹음도 그대로');
  assert.equal(renamed[1], base[1], '다른 목표는 안 건드림');
  assert.equal(renameGoal(base, '1', '  '), base, '빈 제목이면 안 바꿈');
  assert.deepEqual(renameGoal(base, '없는id', '새'), base);
}

// 1.1 나눔: 녹음 길이와 나눔 기록 (방어적으로 읽기)
{
  const one = (extra: Record<string, unknown>) => parseGoals(JSON.stringify([{ ...ok, ...extra }]))[0];
  assert.equal(one({ recordingSec: 12.6 }).recordingSec, 13, '반올림');
  assert.equal(one({ recordingSec: 0 }).recordingSec, undefined, '0은 버림');
  assert.equal(one({ recordingSec: -5 }).recordingSec, undefined, '음수는 버림');
  assert.equal(one({ recordingSec: '30' }).recordingSec, undefined, '글자는 버림');
  assert.equal(one({ recordingSec: 0.2 }).recordingSec, undefined, '반올림해서 0이면 버림');
  assert.equal(parseGoals('[{"id":"1","title":"t","type":"곡","instrument":"드럼","visibility":"나만","date":"2026-12-18","recordingSec":1e999}]')[0].recordingSec, undefined, '무한대는 버림');

  const share = {
    postId: 'p1', ownerId: 'u1', visibility: '친구만', teamId: null,
    recordingUri: 'file:///a.m4a', status: 'ready', sharedAt: '2026-12-22T10:00:00.000Z',
  };
  assert.deepEqual(one({ share }).share, share, '정상 기록은 그대로');
  assert.deepEqual(one({ share: { ...share, visibility: '우리팀만', teamId: 't1', status: 'uploading' } }).share,
    { ...share, visibility: '우리팀만', teamId: 't1', status: 'uploading' });
  assert.equal(one({ share: { ...share, recordingUri: 'server:p1' } }).share?.recordingUri, 'server:p1', '서버 글로 다시 이은 기록도 남음');
  assert.equal(one({ share: { ...share, recordingUri: '' } }).share, undefined, '녹음 칸이 비면 기록을 버림');
  assert.deepEqual(Object.keys(one({ share: { ...share, extra: 1 } }).share!).sort(), Object.keys(share).sort(), '모르는 칸은 버림');
  assert.equal(one({ share: { ...share, visibility: '나만' } }).share, undefined, "'나만'은 나눔이 아님");
  assert.equal(one({ share: { ...share, status: 'done' } }).share, undefined);
  assert.equal(one({ share: { ...share, teamId: 3 } }).share, undefined);
  assert.equal(one({ share: { ...share, teamId: undefined } }).share, undefined, 'teamId 없음(null도 아님)');
  assert.equal(one({ share: { ...share, postId: '' } }).share, undefined);
  assert.equal(one({ share: { ...share, ownerId: null } }).share, undefined);
  assert.equal(one({ share: { ...share, recordingUri: 5 } }).share, undefined);
  assert.equal(one({ share: 'p1' }).share, undefined);
  assert.equal(one({ share: null }).share, undefined);
  assert.equal(one({ share: { ...share, status: 'done' } }).title, ok.title, '나눔 기록이 깨져도 목표는 남음');
}
// toDetails 공개 (서버에서 받은 상세도 같은 방법으로 읽음), 상세 칸 최대 글자
assert.deepEqual(toDetails({ artist: '아이유', song: '밤편지', x: 1, lickFrom: '앨범' }), { artist: '아이유', song: '밤편지' });
assert.equal(toDetails('x'), undefined);
assert.equal(toDetails({}), undefined);
assert.equal(DETAIL_MAX, 100);

// 숨은 도장: 정한 확률대로 나오나
{
  const noon = new Date(2026, 5, 10, 12), N = 600_000;
  const count: Record<string, number> = {};
  for (let i = 0; i < N; i++) { const k = pickStamp([(i + 0.5) / N, 0, 0.9], noon, '드럼', null); count[k] = (count[k] ?? 0) + 1; }
  assert.deepEqual(count, { rocker: N / 30, monster: N / 50, badger: N / 80, golden: N / 300, dove: N - N / 30 - N / 50 - N / 80 - N / 300 });
  const at = (m: number, d: number, h: number, owl = 0.1, r = 0.9, champ: 'wolf' | null = null) => pickStamp([r, owl, 0.9], new Date(2026, m - 1, d, h, 30), '드럼', champ);
  assert.equal(at(12, 25, 12), 'santa');
  assert.equal(at(12, 24, 12), 'dove');
  assert.equal(at(10, 31, 23), 'halloween');
  assert.equal(at(1, 1, 0), 'newyear', '새해 자정에는 올빼미보다 새해');
  assert.deepEqual([16, 17, 18, 19].map((d) => at(2, d, 12)), ['seollal', 'seollal', 'seollal', 'dove']);
  assert.deepEqual([23, 24, 25, 26, 27].map((d) => at(9, d, 12)), ['dove', 'chuseok', 'chuseok', 'chuseok', 'dove']);
  assert.deepEqual([22, 23, 0, 3, 4].map((h) => at(6, 10, h)), ['dove', 'owl', 'owl', 'owl', 'dove']);
  assert.equal(at(6, 10, 2, 0.2), 'dove', '올빼미는 밤에도 5번에 1번');
  assert.equal(at(12, 25, 12, 0, 0.001), 'rocker', '기념일에도 뜻밖의 도장이 나올 수 있음');
  assert.equal(at(12, 25, 12, 0, 0.001, 'wolf'), 'wolf', '왕관 동물이 먼저');
  // 악기 비둘기: 목표의 악기 그대로, 6번에 1번. 직접 입력한 악기는 비둘기
  const band = (name: string, r = 0.16) => pickStamp([0.9, 0.9, r], noon, name, null);
  assert.deepEqual(INSTRUMENTS.map((n) => band(n)), ['bass', 'acoustic', 'electric', 'drums', 'piano', 'vocal', 'violin', 'wind', 'dove']);
  assert.equal(band('드럼', 0.17), 'dove');
  assert.equal(band('constructor'), 'dove');
  // 설날·추석 표가 음력 달력 계산과 같은가
  const f = new Intl.DateTimeFormat('en-u-ca-dangi', { timeZone: 'UTC', month: 'numeric', day: 'numeric' });
  const lunar = (d: string) => f.formatToParts(new Date(`${d}T12:00:00Z`)).filter((p) => p.type !== 'literal').map((p) => p.value).join('/');
  assert.equal(SEOLLAL.length, 25); assert.equal(CHUSEOK.length, 25);
  for (const d of SEOLLAL) assert.equal(lunar(d), '1/1', d);
  for (const d of CHUSEOK) assert.equal(lunar(d), '8/15', d);
}
// 도장 색: 8번에 1번 비밀 색(4가지 똑같이), 나머지는 고른 색
{
  const N = 320_000, c: Record<string, number> = {};
  for (let i = 0; i < N; i++) { const k = pickInk((i + 0.5) / N, 'blue'); c[k] = (c[k] ?? 0) + 1; }
  assert.deepEqual(c, { black: N / 32, yellow: N / 32, mint: N / 32, silver: N / 32, blue: N * 7 / 8 });
  assert.equal(rollInk('green', { stamp: 'dove', ink: 'black' }), 'black', '비밀 색은 다시 찍어도 그대로');
  for (let i = 0; i < 200; i++) assert.equal(rollInk('green', { stamp: 'dove', ink: 'red' }), 'green', '다시 찍어서 비밀 색을 노릴 수 없음');
  assert.equal(inkInfo().color, '#E4572E');
  assert.equal(parseInk('"purple"'), 'purple');
  for (const bad of [null, '', '{', '"black"', '"x"', '3']) assert.equal(parseInk(bad), 'red', '비밀 색은 고를 수 없음');
  const g = { id: '1', title: 'x', type: '릭', instrument: '드럼', visibility: '나만', done: true, date: '2026-06-01', stamp: 'dove' };
  assert.equal(parseGoals(JSON.stringify([{ ...g, ink: 'black' }]))[0].ink, 'black');
  assert.equal(parseGoals(JSON.stringify([{ ...g, ink: '#000' }]))[0].ink, undefined);
  const al = fillAlbum(EMPTY_ALBUM, [{ id: '1', done: true, date: '2026-06-01', ink: 'mint' }]);
  assert.deepEqual(parseStampAlbum(JSON.stringify(al)), al); assert.equal(al.items[0].ink, 'mint');
  assert.equal(new Set([...INKS, ...SECRET_INKS].map((x) => x.color)).size, 10);
}
// 도장 앨범과 왕관 동물
{
  let a: StampAlbum = EMPTY_ALBUM;
  const got: string[] = [];
  for (let i = 1; i <= 500; i++) {
    const c = champDue(a);
    if (c) got.push(`${i}:${champAt(c)}`);
    a = stick(a, { id: `g${i}`, kind: c ? champAt(c) : 'dove', day: '2026-06-10' }, c ?? a.champ);
  }
  assert.deepEqual(got, ['50:crown', '100:eagle', '150:wolf', '200:bear', '250:tiger', '300:lion', '350:elephant', '400:dragon', '450:dragon', '500:dragon']);
  assert.equal(toNextChamp(a), 50);
  assert.equal(toNextChamp(EMPTY_ALBUM), 50);
  // 50번째를 지웠다 다른 목표로 다시 50개가 돼도 왕관을 또 주지 않음
  const b = unstick(stick({ items: Array.from({ length: 49 }, (_, i) => ({ id: `${i}`, kind: 'dove' as const, day: '2026-06-10' })), champ: 0 }, { id: 'x', kind: 'crown', day: '2026-06-10' }, 1), 'x');
  assert.equal(b.items.length, 49); assert.equal(champDue(b), null);
  // 같은 목표는 한 번만 붙음
  assert.equal(stick(a, { id: 'g1', kind: 'dove', day: '2026-06-11' }).items.length, 500);
  // 예전에 받은 도장 채우기: 날짜순, 완료한 것만. 120개를 이미 모았으면 왕관 비둘기부터 차례로
  const old = Array.from({ length: 120 }, (_, i) => ({ id: `o${i}`, done: true, date: i === 119 ? '2026-01-01' : '2026-06-01' }));
  const f = fillAlbum(EMPTY_ALBUM, [...old, { id: 'no', done: false, date: '2026-06-01' }]);
  assert.equal(f.items.length, 120); assert.equal(f.items[0].id, 'o119'); assert.equal(champDue(f), 1);
  assert.equal(champDue({ ...f, champ: 1 }), 2); assert.equal(champDue({ ...f, champ: 2 }), null);
  assert.equal(fillAlbum(f, old), f);
  assert.deepEqual(parseStampAlbum(JSON.stringify(a)), a);
  assert.deepEqual(parseStampAlbum(JSON.stringify({ items: [null, 3, { id: 'a', kind: '용', day: '2026-01-01' }, { id: 'a', kind: 'owl', day: 'x' }, f.items[0], f.items[0]], champ: -1 })), { items: [f.items[0]], champ: 0 });
  for (const bad of [null, '', 'null', '[]', '3', '{']) assert.deepEqual(parseStampAlbum(bad), EMPTY_ALBUM);
  const book = Object.fromEntries(STAMP_SECTIONS[0].stamps.map((x) => [x.kind, { first: '2026-01-01', last: '2026-01-01', n: 1 }]));
  assert.equal(sectionDone(book, STAMP_SECTIONS[0]), true); assert.equal(sectionDone(book, STAMP_SECTIONS[1]), false);
}
// 내 비둘기: 연습한 날만큼 자라고, 작아지지 않음
{
  assert.deepEqual([0, 1, 2, 3, 9, 10, 29, 30, 99, 100, 500].map((d) => petStage({ seen: 0 }, d)), [0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
  assert.equal(petStage({ seen: 3 }, 0), 3);
  assert.deepEqual([daysToGrow(0, 0), daysToGrow(2, 4), daysToGrow(3, 0), daysToGrow(5, 100)], [1, 6, 30, null]);
  assert.deepEqual(visitPet({ seen: 1 }, '2026-06-10'), { seen: 1, visit: '2026-06-10' }, '처음 온 날은 반기는 말 없음');
  assert.deepEqual(visitPet({ seen: 1, visit: '2026-06-08' }, '2026-06-10'), { seen: 1, visit: '2026-06-10' });
  const w = visitPet({ seen: 1, visit: '2026-06-07' }, '2026-06-10');
  assert.equal(w.welcome, '2026-06-10'); assert.equal(visitPet(w, '2026-06-10'), w);
  assert.equal(visitPet({ seen: 1, visit: '2027-01-01' }, '2026-06-10').welcome, undefined, '시계가 뒤로 가도 괜찮음');
  assert.deepEqual(parsePet(JSON.stringify(w)), w);
  assert.deepEqual(parsePet('{"seen":99,"visit":3}'), { seen: 5 });
  for (const bad of [null, 'null', '{', '[]']) assert.deepEqual(parsePet(bad), { seen: 0 });
}
// 비밀 도감
{
  // 도감: 처음 받은 날은 그대로, 횟수는 늘어남. 깨진 저장값은 버림
  const b = addToBook(addToBook({}, 'owl', '2026-01-02'), 'owl', '2026-02-03');
  assert.deepEqual(b, { owl: { first: '2026-01-02', last: '2026-02-03', n: 2 } });
  assert.deepEqual(parseStampBook(JSON.stringify(b)), b);
  assert.deepEqual(parseStampBook(JSON.stringify({ owl: 1, crown: { first: 'x' }, 용: b.owl, golden: { first: '2026-01-02', n: -1 } })), { golden: { first: '2026-01-02', last: '2026-01-02', n: 1 } });
  for (const bad of [null, '', 'null', '[]', '3', '{']) assert.deepEqual(parseStampBook(bad), {});
  assert.deepEqual(fillBook(b, [{ stamp: 'owl', date: '2026-03-01' }, { stamp: 'dove', date: '2026-03-01' }, { stamp: 'monster', date: '2026-03-01', doneAt: '2026-03-02' }]),
    { ...b, monster: { first: '2026-03-02', last: '2026-03-02', n: 1 } });
  const g = { id: 'a', title: 'x', type: '곡', instrument: '드럼', visibility: '나만', date: '2026-12-23', done: false };
  const stampOf = (stamp: unknown) => parseGoals(JSON.stringify([{ ...g, stamp }]))[0].stamp;
  assert.equal(stampOf('monster'), 'monster', '도장을 지운 상태여도 뽑은 그림은 기억');
  assert.equal(stampOf('badger'), 'badger');
  assert.equal(stampOf('용'), undefined);
  assert.equal(stampOf(undefined), undefined, '예전 목표는 비둘기');
}

console.log('목표 저장 테스트 통과 ✅');
