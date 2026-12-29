import { currentFileUri, parseGoals, validateDetails, cleanDetails, describeGoal, cleanTitle, renameGoal, toDetails, TITLE_MAX, DETAIL_MAX, INSTRUMENTS, VISIBILITY, visibilityName } from './goals.ts';
import {
  inkInfo, INKS, parseInk, pickInk, rollInk, SECRET_INKS,
  addToBook, champAt, champDue, CHUSEOK, EMPTY_ALBUM, fillAlbum, fillBook, parseStampAlbum, parseStampBook, pickStamp, sectionDone, SEOLLAL, STAMP_SECTIONS,
  ANIMAL_STAMPS, stick, toNextChamp, unstick, type StampAlbum, type StampBook,
} from './stamps.ts';
import { DEFAULT_RIG } from './tone/rig.ts';
import { makeTone } from './tone/tones.ts';
import { EMPTY_LIBRARY } from './library/library.ts';
import { backupName, makeBackup, mergeRecords, readBackup, type Records } from './backup.ts';
import { exportedFolders, exportFolder, exportName, importFolders, makeIndex, matchRecordings, nameMaker, uniqueName } from './recordingExport.ts';
import { ANIMALS, eggOf, isAnimal, mergeHatched, pickAnimal, STAGE, tierWeights, toHatched, warmthOf, type AnimalId, type Hatched } from './hatch.ts';
import { chooseFriend, daysToGrow, parsePet, petStage, seePet, visitPet } from './pet.ts';
import { readFileSync } from 'node:fs';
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
  // '친구만'은 2026-12-26에 없앰: 안 올린 목표는 '나만'으로, 이미 올린 글의 기록은 그대로
  assert.equal(one({ visibility: '친구만' }).visibility, '나만');
  assert.equal(one({ visibility: '친구만', share }).visibility, '친구만');
  assert.deepEqual(VISIBILITY.map(visibilityName), ['나만', '우리팀만', '모두에게']);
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
  for (let i = 0; i < N; i++) { const k = pickStamp([(i + 0.5) / N, 0, 0.9, 0.99], noon, '드럼', null); count[k] = (count[k] ?? 0) + 1; }
  assert.deepEqual(count, { rocker: N / 30, monster: N / 50, badger: N / 80, golden: N / 300, dove: N - N / 30 - N / 50 - N / 80 - N / 300 });
  const at = (m: number, d: number, h: number, owl = 0.1, r = 0.9, champ: 'wolf' | null = null) => pickStamp([r, owl, 0.9, 0.99], new Date(2026, m - 1, d, h, 30), '드럼', champ);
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
  const band = (name: string, r = 0.16, animal = 0.99) => pickStamp([0.9, 0.9, r, animal], noon, name, null);
  // 알에서 태어나는 동물: 저마다 정한 확률대로. 뜻밖의 도장·기념일·올빼미 다음, 악기 비둘기보다 먼저
  const pals: Record<string, number> = {}, P = 300_000;
  for (let i = 0; i < P; i++) { const k = pickStamp([0.9, 0.9, 0, (i + 0.5) / P], noon, '드럼', null); pals[k] = (pals[k] ?? 0) + 1; }
  let restOf = P;
  for (const { kind, odds } of ANIMAL_STAMPS) { assert.equal(pals[kind], P / odds, kind); restOf -= P / odds; }
  assert.equal(pals.drums, restOf);
  assert.equal(pickStamp([0.9, 0.9, 0, 0], new Date(2026, 11, 25, 12), '드럼', null), 'santa');
  assert.deepEqual(ANIMALS.map((a) => a.id), STAMP_SECTIONS[4].stamps.map((x) => x.kind), '도감 묶음과 친구들의 순서가 같음');
  assert.deepEqual(STAGE.flat().sort(), ANIMALS.map((a) => a.id).sort(), '축하 공연에는 동물이 모두 한 번씩 나옴');
  assert.deepEqual(ANIMALS.map((a) => a.id).filter((id) => id !== 'monster').sort(), ANIMAL_STAMPS.map((a) => a.kind).sort(), '알에서 태어나는 동물은 모두 도장으로도 만날 수 있음 (괴수는 뜻밖의 도장)');
  assert.ok(ANIMAL_STAMPS.reduce((a, x) => a + 1 / x.odds, 0) < 0.2, '동물 도장은 가끔만');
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
// 🥚 새 알: 연습한 날 30일마다 하나, 10일 더 연습하면 깨어남
{
  const D = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10));
  const met = (...ids: AnimalId[]): StampBook => Object.fromEntries(ids.map((id) => [id, { first: '2026-01-01', last: '2026-01-01', n: 1 }]));
  const all = met(...ANIMALS.map((a) => a.id));
  const born = (n: number): Hatched[] => ANIMALS.slice(0, n).map((a) => ({ id: a.id, day: '2026-02-01' }));
  const at = (days: number, had = 0, book = all) => { const e = eggOf(born(had), D(days), book); return `${e.state}:${e.left}:${e.fresh}:${e.since.length}`; };
  assert.deepEqual([0, 29, 30, 31, 39, 40, 95].map((n) => at(n)), ['none:30:false:0', 'none:1:false:0', 'warm:10:true:0', 'warm:9:false:1', 'warm:1:false:9', 'ready:0:false:10', 'ready:0:false:10']);
  assert.deepEqual([40, 59, 60, 70, 95].map((n) => at(n, 1)), ['none:20:false:0', 'none:1:false:0', 'warm:10:true:0', 'ready:0:false:10', 'ready:0:false:10'], '밀린 알은 하나씩 차례로');
  assert.equal(at(40, 0, {}), 'wait:0:false:10', '도장에서 만난 동물이 없으면 기다림');
  assert.equal(at(70, 1, met(ANIMALS[0].id)), 'wait:0:false:10', '이미 태어난 동물뿐이어도 기다림');
  assert.equal(at(500, ANIMALS.length), 'all:0:false:0');
  assert.deepEqual(eggOf([], D(45), all).since, D(45).slice(30, 40), '알이 온 뒤의 10일만 셈');

  // 따뜻함: 하루 최대 6 (연습한 날 1, 30분까지 3, 녹음 2개까지 2)
  const ten = D(10), rec = (day: string, more = {}) => ({ date: day, recordingUri: 'file:///x', ...more });
  assert.equal(warmthOf([], {}, []), 0);
  assert.equal(warmthOf(ten, {}, []), 10 / 60, '도장만 받은 날도 조금은 따뜻해짐');
  assert.equal(warmthOf([ten[0]], { [ten[0]]: 599 }, []), 1 / 60); assert.equal(warmthOf([ten[0]], { [ten[0]]: 1200 }, []), 3 / 60);
  assert.equal(warmthOf([ten[0]], { [ten[0]]: 36_000 }, [1, 2, 3, 4].map(() => rec(ten[0]))), 6 / 60, '10시간 연습하고 4개 녹음해도 하루 몫까지만');
  assert.equal(warmthOf([ten[1]], {}, [rec(ten[0], { doneAt: ten[1] }), { date: ten[1] }]), 2 / 60, '완료한 날의 녹음으로 셈, 녹음이 없으면 안 셈');
  assert.equal(warmthOf(D(20), Object.fromEntries(D(20).map((d) => [d, 1800])), D(20).flatMap((d) => [rec(d), rec(d)])), 1);

  // 뽑기: 따뜻할수록 귀한 동물 쪽으로. 만난 동물만, 이미 태어난 동물은 빼고
  const N = 20_000, share = (warmth: number, had: Hatched[] = [], book = all) => {
    const c: Record<string, number> = {};
    for (let i = 0; i < N; i++) { const k = pickAnimal([(i + 0.5) / N, (i % 60) / 60], warmth, had, book)!; c[k] = (c[k] ?? 0) + 1; }
    return c;
  };
  for (const w of [0, 0.5, 1, 9, -9]) assert.equal(tierWeights(w).reduce((a, b) => a + b, 0), 100);
  const cold = share(0), hot = share(1), about = (a: number, b: number) => Math.abs(a - b) < N * 0.005;
  for (const [c, want] of [[cold, [78, 18, 3, 1]], [hot, [25, 35, 25, 15]]] as const) for (const { id, tier } of ANIMALS) {
    assert.ok(about(c[id], (N * want[tier]) / 100 / ANIMALS.filter((a) => a.tier === tier).length), `${id}: 같은 등급끼리는 똑같이 ${JSON.stringify(c)}`);
  }
  assert.deepEqual(share(1, [], met('ostrich')), { ostrich: N }); assert.deepEqual(share(0, [{ id: 'penguin', day: '2026-02-01' }], met('penguin', 'cerberus')), { cerberus: N });
  assert.equal(pickAnimal([0, 0], 1, [], {}), null); assert.equal(pickAnimal([0, 0], 1, born(ANIMALS.length), all), null);
  for (const d of [0, 0.999999999]) for (const w of [0, 1]) assert.ok(isAnimal(pickAnimal([d, d], w, [], all)));

  // 저장과 백업
  const h: Hatched[] = [{ id: 'penguin', day: '2026-02-01' }, { id: 'cerberus', day: '2026-04-01' }];
  assert.deepEqual(toHatched([h[0], { id: 'penguin', day: '2026-05-01' }, null, 3, { id: 'godzilla', day: '2026-02-01' }, { id: 'ostrich', day: 'x' }, h[1]]), h);
  for (const bad of [undefined, null, 'x', {}, 3]) assert.deepEqual(toHatched(bad), []);
  assert.deepEqual(mergeHatched([h[1]], [{ id: 'cerberus', day: '2026-03-01' }, h[0]]), [h[0], { id: 'cerberus', day: '2026-03-01' }]);
  const pet = { seen: 5, visit: '2026-06-01', welcome: '2026-06-01', hatched: h, friend: 'cerberus' as const };
  assert.deepEqual(parsePet(JSON.stringify(pet)), pet);
  assert.equal(parsePet(JSON.stringify({ ...pet, friend: 'ostrich' })).friend, undefined, '안 태어난 동물은 고를 수 없음');
  // 앱을 열거나 비둘기를 눌러도 태어난 동물은 그대로
  assert.deepEqual(visitPet(pet, '2026-06-02'), { seen: 5, visit: '2026-06-02', hatched: h, friend: 'cerberus' });
  assert.deepEqual(seePet(pet, 3), { seen: 5, visit: '2026-06-01', hatched: h, friend: 'cerberus' });
  assert.deepEqual(chooseFriend(pet, null), { seen: 5, visit: '2026-06-01', welcome: '2026-06-01', hatched: h });
  assert.equal(chooseFriend(pet, 'penguin').friend, 'penguin');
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

// 아이폰 앱 업데이트로 앱 폴더 이름이 바뀌어도 녹음을 찾음
{
  const doc = 'file:///var/mobile/Containers/Data/Application/NEW-222/Documents/';
  const old = 'file:///var/mobile/Containers/Data/Application/OLD-111/Documents/';
  assert.equal(currentFileUri(`${old}ExpoAudio/recording-1.m4a`, doc), `${doc}ExpoAudio/recording-1.m4a`);
  assert.equal(currentFileUri(`${old}ToneRecordings/tone-1.m4a`, doc.slice(0, -1)), `${doc}ToneRecordings/tone-1.m4a`, '끝에 /가 없어도');
  assert.equal(currentFileUri(`${old}a/Documents/b.m4a`, doc), `${doc}a/Documents/b.m4a`, '안쪽에 같은 이름의 폴더가 있어도');
  assert.equal(currentFileUri(`${doc}ExpoAudio/r.m4a`, doc), `${doc}ExpoAudio/r.m4a`);
  const android = 'file:///data/user/0/com.x/files/';
  assert.equal(currentFileUri(`${android}Audio/r.m4a`, android), `${android}Audio/r.m4a`, '안드로이드는 그대로');
  assert.equal(currentFileUri('idb:1-2', doc), 'idb:1-2', '웹은 그대로');
}

// 📦 녹음 내보내기: 파일 이름
{
  const n = (title: string) => exportName({ date: '2026-12-25', title });
  assert.equal(n('밤편지 1절'), '2026-12-25 밤편지 1절');
  assert.equal(n('AC/DC: "Back" <1>?'), '2026-12-25 AC-DC- -Back- -1-', '파일 이름에 못 쓰는 글자');
  assert.equal(n('C# 스케일 100%'), '2026-12-25 C# 스케일 100%', '#과 %는 쓸 수 있음');
  assert.equal(n('../../위로'), '2026-12-25 ..-..-위로', '다른 폴더로 빠져나가지 못함');
  assert.equal(n('줄\n바꿈\u0000'), '2026-12-25 줄 바꿈');
  assert.equal(n(`${'가'.repeat(59)}😀`.slice(0, 60)), `2026-12-25 ${'가'.repeat(59)}`, '반쪽 이모지');
  assert.equal(n('끝 😀'), '2026-12-25 끝 😀');
  const next = nameMaker();
  assert.deepEqual(['Solo', 'solo', 'Solo', 'Solo (2)', 'Lick'].map(next), ['Solo', 'solo (2)', 'Solo (3)', 'Solo (2) (2)', 'Lick'], '겹치는 이름');
  assert.equal(uniqueName('a', (x) => ['a', 'a (2)'].includes(x)), 'a (3)');
  assert.equal(exportFolder('2026-12-25'), 'Practice and peace 2026-12-25');
  assert.ok(Buffer.byteLength(`${n('ก'.repeat(TITLE_MAX))} (99).webm`) <= 255, '가장 긴 이름도 파일 이름 한도(255바이트) 안');
}

// 📥 녹음 다시 넣기: 파일과 목표 짝짓기
{
  const g = (id: string, title: string, recordingUri?: string) => ({ id, title, date: '2026-12-25', ...(recordingUri ? { recordingUri } : {}) });
  const goals = [g('1', '밤편지'), g('2', 'Solo'), g('3', 'Solo'), g('4', 'Lick (2)'), g('5', '있음', 'file:///old.m4a')];
  const m = (files: string[], index: string | null = null) => {
    const r = matchRecordings(files, index, goals);
    return [r.matches.map((x) => `${x.goal}${x.sec ? `:${x.sec}` : ''}`).join(), r.unknown.length];
  };
  assert.deepEqual(m(['2026-12-25 밤편지.m4a']), ['1', 0]);
  assert.deepEqual(m(['2026-12-25 밤편지.m4a'.normalize('NFD')]), ['1', 0], '맥을 거쳐 자모가 나뉜 이름');
  assert.deepEqual(m(['2026-12-25 밤편지 (1).M4A', '2026-12-25 밤편지(1).webm']), ['1,1', 0], '내려받기로 (1)이 붙은 이름');
  assert.deepEqual(m(['2026-12-25 lick (2).webm']), ['4', 0], '제목이 원래 (2)로 끝남');
  assert.deepEqual(m(['2026-12-25 Solo.m4a', '2026-12-25 Solo (2).m4a']), ['', 2], '같은 제목이 여럿이면 아무 데나 넣지 않음');
  const index = makeIndex([{ file: '2026-12-25 Solo.m4a', goal: '3', sec: 12 }, { file: '2026-12-25 Solo (2).m4a', goal: '2' }, { file: '옛 제목.m4a', goal: '1' }, { file: '2026-12-25 밤편지.m4a', goal: '99' }]);
  assert.deepEqual(m(['2026-12-25 Solo.m4a', '2026-12-25 Solo (2).m4a', '옛 제목.m4a'], index), ['3:12,2,1', 0], '목록이 있으면 목록대로');
  assert.deepEqual(m(['2026-12-25 밤편지.m4a'], index), ['', 1], '목록에 적힌 목표가 없으면 이름이 같아도 안 넣음');
  assert.deepEqual(m(['2026-12-25 밤편지.m4a', '노래.mp3', '.숨김.m4a', 'recordings.json'], '깨짐{'), ['1', 0], '깨진 목록, 상관없는 파일');
  for (const bad of ['null', '[]', '{"app":"practice-and-peace","files":[null,3,{"file":1}]}']) assert.deepEqual(m(['2026-12-25 밤편지.m4a'], bad), ['1', 0]);
  assert.deepEqual(exportedFolders(['a', exportFolder('2026-12-01'), exportFolder('2026-12-25')]), [exportFolder('2026-12-25'), exportFolder('2026-12-01')], '새 폴더부터');

  const got: string[] = [];
  const folder = (name: string, files: string[], bad = '') => ({ files, index: null, keep: async (f: string) => { if (f === bad) throw new Error('x'); return `${name}/${f}`; } });
  const all = ['2026-12-25 밤편지.m4a', '2026-12-25 lick (2).m4a', '2026-12-25 있음.m4a', '2026-12-25 없음.m4a'];
  const res = await importFolders([folder('A', all, all[0]), folder('B', all, all[1])], goals, (id, uri) => got.push(`${id}=${uri}`), () => {});
  assert.deepEqual(got, [`4=A/${all[1]}`, `1=B/${all[0]}`], '한 목표에 한 번만, 실패하면 다음 폴더에서');
  assert.deepEqual(res, { added: 2, had: 1, unknown: 1, failed: 0 });
  assert.deepEqual(await importFolders([folder('A', [])], goals, () => {}, () => {}), { added: 0, had: 0, unknown: 0, failed: 0 });
}

// 💾 백업: 묶기 → 읽기 → 합치기
{
  const g = (id: string, done: boolean, more = {}) => ({ id, title: `목표${id}`, type: '곡', instrument: '드럼', visibility: '나만', done, date: '2026-12-01', ...more });
  const tone = (id: string, name: string) => makeTone(DEFAULT_RIG, EMPTY_LIBRARY, id, name);
  const old: Records = {
    goals: [g('300', true, { toneId: 't-1', stamp: 'king', doneAt: '2026-12-03', ink: 'blue', recordingUri: 'file:///x/Documents/a.m4a', recordingSec: 9, practiceSec: 60,
      share: { postId: 'p', ownerId: 'o', visibility: '모두', teamId: null, recordingUri: 'u', status: 'ready', sharedAt: 's' } }), g('100', true, { doneAt: '2026-12-01' })],
    log: { '2026-12-01': 600, '2026-12-03': 60 },
    book: { owl: { first: '2026-12-01', last: '2026-12-03', n: 3 } },
    album: { items: [{ id: '50', kind: 'dove', day: '2026-11-01' }, { id: '100', kind: 'dove', day: '2026-12-01' }, { id: '300', kind: 'owl', day: '2026-12-03', ink: 'blue' }], champ: 1 },
    pet: { seen: 3, visit: '2026-12-03' },
    tones: [tone('t-1', '솔로'), tone('t-2', '클린')],
  };
  old.goals[0].stamp = 'owl';
  const text = makeBackup(old, '2026-12-23T00:00:00Z');
  assert.ok(!/recording|share|postId|visit"/.test(text), '녹음 주소·공유 기록은 안 들어감');
  const b = readBackup(`\uFEFF${text}`) as Records;
  assert.deepEqual(b.goals.map((x) => [x.id, x.stamp, x.ink, x.practiceSec, x.doneAt]), [['300', 'owl', 'blue', 60, '2026-12-03'], ['100', undefined, undefined, undefined, '2026-12-01']]);

  // 새 폰: 그대로 돌아옴
  const empty: Records = { goals: [], log: {}, book: {}, album: { items: [], champ: 0 }, pet: { seen: 0, visit: '2026-12-23' }, tones: [] };
  const fresh = mergeRecords(empty, b);
  assert.deepEqual(fresh.goals, b.goals);
  assert.deepEqual([fresh.log, fresh.book, fresh.album, fresh.tones], [old.log, old.book, old.album, old.tones]);
  assert.equal(fresh.goals[0].toneId, 't-1', '목표에 연결한 톤도 그대로');
  assert.deepEqual(fresh.pet, { seen: 3, visit: '2026-12-23' });
  assert.deepEqual(mergeRecords(fresh, b), fresh, '두 번 넣어도 같음');

  // 쓰던 폰: 이 폰 기록이 이김, 지운 도장은 안 돌아옴
  const mine: Records = {
    goals: [g('400', true, { doneAt: '2026-12-02' }), g('300', false, { title: '바꾼 이름', recordingUri: 'file:///mine' })],
    log: { '2026-12-01': 700, '2026-12-02': 5 },
    book: { owl: { first: '2026-12-02', last: '2026-12-09', n: 1 } },
    album: { items: [{ id: '400', kind: 'dove', day: '2026-12-02' }], champ: 0 },
    pet: { seen: 4 },
    tones: [tone('t-1', '내가 바꾼 이름')],
  };
  const m = mergeRecords(mine, b);
  assert.deepEqual(m.goals.map((x) => x.id), ['400', '300', '100']);
  assert.equal(m.goals[1], mine.goals[1], '이 폰의 목표와 녹음은 그대로');
  assert.deepEqual(m.log, { '2026-12-01': 700, '2026-12-02': 5, '2026-12-03': 60 });
  assert.deepEqual(m.book, { owl: { first: '2026-12-01', last: '2026-12-09', n: 3 } });
  assert.deepEqual(m.album.items.map((x) => x.id), ['50', '100', '400']);
  assert.deepEqual([m.album.champ, m.pet.seen], [1, 4]);
  assert.deepEqual(m.tones.map((x) => x.name), ['내가 바꾼 이름', '클린']);

  // 알에서 태어난 동물도 되살아나고, 쓰던 폰과 합쳐짐 (고른 친구는 이 폰이 이김)
  const pals = { ...old, pet: { ...old.pet, hatched: [{ id: 'cerberus' as const, day: '2026-11-01' }], friend: 'cerberus' as const } };
  const pb = readBackup(makeBackup(pals, '2026-12-23T00:00:00Z')) as Records;
  assert.deepEqual(mergeRecords(empty, pb).pet, { seen: 3, visit: '2026-12-23', hatched: pals.pet.hatched, friend: 'cerberus' });
  const both = mergeRecords({ ...mine, pet: { seen: 4, hatched: [{ id: 'penguin', day: '2026-12-01' }], friend: 'penguin' } }, pb).pet;
  assert.deepEqual(both, { seen: 4, hatched: [{ id: 'cerberus', day: '2026-11-01' }, { id: 'penguin', day: '2026-12-01' }], friend: 'penguin' });

  // 이상한 파일
  for (const bad of ['', '{', 'null', '[]', '{"app":"other","v":1,"goals":[]}', '{"app":"practice-and-peace","v":1}']) assert.equal(readBackup(bad), 'bad', bad);
  assert.equal(readBackup('{"app":"practice-and-peace","v":2,"goals":[]}'), 'newer');
  const evil = readBackup(JSON.stringify({ app: 'practice-and-peace', v: 1, goals: [g('1', true, { recordingUri: 'file:///etc/x' }), null, 5], log: 3, album: 'x', pet: [] })) as Records;
  assert.deepEqual(evil.tones, [], '톤이 없던 때의 백업도 읽힘');
  assert.deepEqual([evil.goals.length, evil.goals[0].recordingUri, evil.log, evil.album.items, evil.pet], [1, undefined, {}, [], { seen: 0 }]);
  assert.equal(backupName('2026-12-23'), 'practice-and-peace-2026-12-23.json');
}

// 📜 앱이 쓰는 패키지는 모두 오픈소스 라이선스 화면에 있어야 함 (빠졌으면 store/make-licenses.cjs 다시 실행)
{
  const json = (f: string) => JSON.parse(readFileSync(new URL(f, import.meta.url), 'utf8'));
  const { items, texts } = json('./licenses.json') as { items: { name: string; t: number }[]; texts: string[] };
  for (const name of Object.keys(json('../package.json').dependencies)) assert.ok(items.some((x) => x.name === name), `라이선스 없음: ${name}`);
  for (const x of items) assert.ok(texts[x.t]?.length > 100, x.name);
}

console.log('목표 저장 테스트 통과 ✅');
