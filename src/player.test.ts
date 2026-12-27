import assert from 'node:assert';
import { cleanVolume, parseVolume, VOLUME_STEP, volumeGain } from './audio/volume.ts';
import {
  bpmAtOriginal, bpmAtRate, clampRate, EMPTY_LOOP, fmtTime, fmtTimeFine,
  loopJumpTarget, nudgeLoop, setLoopA, setLoopB,
} from './player/practice.ts';
import { buildParts, DEFAULT_BACKING, flatParts, parseBacking, pauseSpotter, playFrom, recordFrom, type Part, type Sample } from './player/backing.ts';

// 속도: 50~150%, 1단위
assert.equal(clampRate(49), 50);
assert.equal(clampRate(73.4), 73);
assert.equal(clampRate(200), 150);
assert.equal(clampRate(NaN), 100);

// 구간 반복
let L = setLoopA(EMPTY_LOOP, 10);
assert.deepEqual(L, { a: 10, b: null, on: false });
L = setLoopB(L, 15);
assert.deepEqual(L, { a: 10, b: 15, on: true });
assert.equal(loopJumpTarget(L, 14.9), null);
assert.equal(loopJumpTarget(L, 15.05), 10);
assert.equal(loopJumpTarget(L, 3), 10, '구간 앞으로 옮겨가면 A로');
assert.equal(loopJumpTarget({ ...L, on: false }, 20), null);
assert.deepEqual(setLoopB(setLoopA(EMPTY_LOOP, 20), 12), { a: 12, b: 20, on: true }, 'B가 A보다 앞이면 바꿈');
assert.deepEqual(setLoopB(EMPTY_LOOP, 8), { a: 0, b: 8, on: true }, 'A 없으면 처음부터');
assert.deepEqual(setLoopB(setLoopA(EMPTY_LOOP, 5), 5.1), { a: 5, b: null, on: false }, '너무 짧은 구간 무시');
assert.deepEqual(setLoopA(L, 14.9), { a: 14.9, b: null, on: false }, 'B 바로 앞/뒤로 A 옮기면 B 지움');
assert.deepEqual(nudgeLoop(L, 'a', -0.5, 60), { a: 9.5, b: 15, on: true });
assert.deepEqual(nudgeLoop(L, 'b', 100, 60), { a: 10, b: 60, on: true });
assert.deepEqual(nudgeLoop(L, 'a', 100, 60).a, 14.7);
assert.equal(fmtTime(75.9), '1:15');
assert.equal(fmtTimeFine(75.93), '1:15.9');
assert.equal(bpmAtRate(120, 75), 90);

// 탭 템포: 75% 속도에서 90 BPM으로 두드림 → 원래 곡은 120
assert.equal(bpmAtOriginal(90, 75), 120);
assert.equal(bpmAtOriginal(100, 100), 100);
assert.equal(bpmAtRate(bpmAtOriginal(91.3, 80), 80), 91);

// 음량 노브
assert.deepEqual([0, 0.05, 0.52, 1, 3, -1, NaN, null].map(cleanVolume), [0, 0.05, 0.5, 1, 1, 0, 1, 1]);
let vol = 0;
for (let i = 0; i < 20; i++) vol = cleanVolume(vol + VOLUME_STEP); // 한 칸씩 20번이면 정확히 100%
assert.equal(vol, 1);
for (let i = 0; i < 20; i++) vol = cleanVolume(vol - VOLUME_STEP);
assert.equal(vol, 0);
assert.equal(volumeGain(0.5), 0.25);
assert.deepEqual([volumeGain(0), volumeGain(1)], [0, 1]);
assert.deepEqual([null, '0.4', '깨짐', '"a"'].map(parseVolume), [1, 0.4, 1, 1]);

// 🎧 백킹트랙: 설정
assert.deepEqual(parseBacking(null), DEFAULT_BACKING);
assert.deepEqual(parseBacking('이상한 글'), DEFAULT_BACKING);
assert.deepEqual(parseBacking('[]'), DEFAULT_BACKING);
assert.deepEqual(parseBacking(JSON.stringify({ on: false, level: 0.42, shiftMs: 33 })), { on: false, auto: true, level: 0.4 }); // 예전에 저장한 '시간 맞추기'(shiftMs)는 버림
assert.equal(parseBacking(JSON.stringify({ on: true, auto: false, level: 1 })).auto, false);
// 🎧 같이 시작: 멈춰 둔 자리부터, 다 들은 노래는 처음부터, 구간 반복 중이면 언제나 A부터
assert.equal(recordFrom(12.3, 60, null), 12.3);
assert.equal(recordFrom(59.9, 60, null), 0);
assert.equal(recordFrom(12.3, 60, 8), 8);
assert.equal(recordFrom(5, 0, null), 5); // 길이를 아직 모를 때
assert.equal(recordFrom(NaN, NaN, null), 0);
// 그냥 재생: 구간 반복 중이어도 멈춘 자리에서 이어지고, 끝에서만 A로
assert.equal(playFrom(12.3, 60, 8), 12.3);
assert.equal(playFrom(60, 60, 8), 8);
assert.equal(playFrom(60, 60, null), 0);

// 🎧 백킹트랙: 적어 둔 위치 → 노래 조각. 노래 시간 = song(진짜 시각), 재는 값은 ±10ms 흔들림
const shaky = (i: number) => ((i * 7919) % 21 - 10) / 1000;
const record = (from: number, to: number, song: (t: number) => { pos: number; rate?: number; playing?: boolean; uri?: string }): Sample[] =>
  Array.from({ length: Math.floor((to - from) / 0.05) + 1 }, (_, i) => {
    const t = from + i * 0.05;
    const { pos, rate = 1, playing = true, uri = 'a' } = song(t);
    return { t, uri, rate, playing, pos: pos + (playing ? shaky(i) : 0) };
  });
const near = (a: Part[], b: Part[], tol = 0.03) => {
  assert.equal(a.length, b.length, JSON.stringify(a));
  a.forEach((p, i) => (['at', 'from', 'len', 'rate'] as const).forEach((k) => assert.ok(Math.abs(p[k] - b[i][k]) <= tol, `${i} ${k}: ${p[k]} ≠ ${b[i][k]}`)));
};
// 처음부터 끝까지 틀어 둠: 100초에 녹음 시작, 그때 노래는 12초
const whole = buildParts(record(100, 110, (t) => ({ pos: t - 88 })), 100, 110);
assert.equal(whole.length, 1);
near(whole[0].parts, [{ at: 0, from: 12, len: 10, rate: 1 }], 0.006);
// 맞추기: +100ms = 노래가 0.1초 늦게, -100ms = 0.1초 일찍 (끝까지 채움)
near(buildParts(record(100, 110, (t) => ({ pos: t - 88 })), 100, 110, 0.1)[0].parts, [{ at: 0, from: 11.9, len: 10, rate: 1 }], 0.006);
near(buildParts(record(100, 110, (t) => ({ pos: t - 88 })), 100, 110, -0.1)[0].parts, [{ at: 0, from: 12.1, len: 10, rate: 1 }], 0.006);
// 느리게 75%
near(buildParts(record(0, 8, (t) => ({ pos: 4 + t * 0.75, rate: 0.75 })), 0, 8)[0].parts, [{ at: 0, from: 4, len: 8, rate: 0.75 }], 0.006);
// 녹음 중에 틀기: 2.03초에 시작, 6초에 멈춤
near(buildParts(record(0, 9, (t) => ({ pos: Math.min(3.97, Math.max(0, t - 2.03)), playing: t >= 2.03 && t < 6 })), 0, 9)[0].parts, [{ at: 2.03, from: 0, len: 3.97, rate: 1 }]);
// 구간 반복 3초~5초
near(buildParts(record(0, 6, (t) => ({ pos: 3 + (t % 2) })), 0, 6)[0].parts,
  [{ at: 0, from: 3, len: 2, rate: 1 }, { at: 2, from: 3, len: 2, rate: 1 }, { at: 4, from: 3, len: 2, rate: 1 }], 0.06);
// 중간에 속도 바꾸기 + 다른 노래로 바꾸기
const two = buildParts(record(0, 9, (t) => t < 3 ? { pos: t } : t < 6 ? { pos: 3 + (t - 3) / 2, rate: 0.5 } : { pos: t - 6, uri: 'b' }), 0, 9);
assert.deepEqual(two.map((x) => x.uri), ['a', 'b']);
near(two[0].parts, [{ at: 0, from: 0, len: 3, rate: 1 }, { at: 3, from: 3, len: 3, rate: 0.5 }], 0.06);
near(two[1].parts, [{ at: 6, from: 0, len: 3, rate: 1 }], 0.06);
// 안 틀었음 / 안 올려 둠
// 안드로이드: 20초에 앱을 나가면 재는 시계가 멈춤. 나가는 순간 한 번 더 재면(멈춤) 60초에 돌아올 때까지는 노래가 안 들어감
const away = [...record(0, 20, (t) => ({ pos: t })), { t: 20.03, uri: 'a', pos: 20, rate: 1, playing: false }, ...record(60, 80, (t) => ({ pos: t - 40 }))];
near(buildParts(away, 0, 80)[0].parts, [{ at: 0, from: 0, len: 20, rate: 1 }, { at: 60, from: 20, len: 20, rate: 1 }], 0.06);
assert.deepEqual(buildParts(record(0, 5, () => ({ pos: 7, playing: false })), 0, 5), []);
assert.deepEqual(buildParts([], 0, 5), []);
assert.deepEqual(flatParts([{ at: 1, from: 2, len: 3, rate: 1 }, { at: 4, from: 5, len: 6, rate: 0.5 }]), [1, 2, 3, 1, 4, 5, 6, 0.5]);

// 녹음이 중간에 멈췄는지 (아이폰): 녹음된 길이가 시각을 따라가면 괜찮고, 한 번이라도 벌어지면 멈췄던 것
const spot = (stops: [number, number][], late = 180, end = 60000) => {
  const s = pauseSpotter();
  const rec = (t: number) => Math.max(0, t - late - stops.reduce((n, [at, len]) => n + Math.max(0, Math.min(len, t - at)), 0));
  for (let t = 500; t < end; t += 500) if (!stops.some(([at, len]) => t >= at && t < at + len)) s.see(1e12 + t, rec(t));
  return s.paused(1e12 + end, rec(end));
};
assert.equal(spot([]), false);
assert.equal(spot([], 1500), false, '늦게 시작한 것은 멈춘 게 아님');
assert.equal(spot([[30000, 200]]), false, '잠깐 버벅임');
assert.equal(spot([[30000, 1000]]), true, '1초 멈춤');
assert.equal(spot([[59000, 5000]]), true, '멈춘 채로 끝남');
assert.equal(spot([[10000, 400], [20000, 400]]), true, '조금씩 두 번');
assert.equal(pauseSpotter().paused(1e12, 300), false, '너무 짧아서 한 번도 못 봄');

console.log('플레이어 테스트 통과 ✅');
