import assert from 'node:assert';
import {
  barSeconds, beatAt, clampMetroBpm, clickTimes, DEFAULT_METRONOME, parseMetronome, renderLoop, SOUNDS, synthClick, tapTempo,
} from './metronome/metronome.ts';
import { encodeWav } from './audio/dsp.ts';

const s = (o: Partial<typeof DEFAULT_METRONOME>) => ({ ...DEFAULT_METRONOME, ...o });

assert.equal(clampMetroBpm(10), 30);
assert.equal(clampMetroBpm(999), 300);
assert.equal(clampMetroBpm(120.4), 120);
assert.equal(barSeconds(s({ bpm: 120, beatsPerBar: 4 })), 2);
assert.equal(barSeconds(s({ bpm: 60, beatsPerBar: 5 })), 5);

// 박자 쪼개기: 4/4 4분음표 → 4번, 첫 박만 악센트
const q = clickTimes(s({ bpm: 120 }));
assert.deepEqual(q.map((c) => c.time), [0, 0.5, 1, 1.5]);
assert.deepEqual(q.map((c) => c.level), ['accent', 'beat', 'beat', 'beat']);
// 악센트 끄기
assert.ok(clickTimes(s({ accent: false })).every((c) => c.level !== 'accent'));
// 8분, 16분, 셋잇단, 육연음 개수와 간격
for (const [sub, n] of [[2, 8], [4, 16], [3, 12], [6, 24]] as const) {
  const c = clickTimes(s({ bpm: 60, subdivision: sub }));
  assert.equal(c.length, n);
  assert.ok(Math.abs(c[1].time - 1 / sub) < 1e-9, `subdivision ${sub}`);
  assert.equal(c.filter((x) => x.level === 'sub').length, n - 4);
}
// 5/4 박자
const five = clickTimes(s({ bpm: 100, beatsPerBar: 5 }));
assert.equal(five.length, 5);
assert.ok(Math.abs(five[4].time - 2.4) < 1e-9);

// 재생 위치 → 박 번호
const st = s({ bpm: 120, beatsPerBar: 4 });
assert.deepEqual([0, 0.49, 0.5, 1.99, 2.0, 2.6].map((t) => beatAt(st, t)), [0, 0, 1, 3, 0, 1]);

// 소리 4종 모두 만들어지고, 악센트가 더 큼
for (const { id } of SOUNDS) {
  const peak = (a: Float32Array) => a.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
  const a = synthClick(id, 'accent');
  const b = synthClick(id, 'sub');
  assert.ok(peak(a) > 0.2 && peak(a) <= 1.2, `${id} 소리 크기`);
  assert.ok(peak(a) > peak(b), `${id} 악센트가 더 커야 함`);
}

// 반복용 소리: 최소 8초, 마디 단위, 클릭이 정확한 위치에
const loop = renderLoop(s({ bpm: 120, beatsPerBar: 4 }));
assert.equal(loop.bars, 4);
assert.equal(loop.samples.length, 8 * 44100);
const at = (sec: number) => Math.abs(loop.samples[Math.round(sec * 44100) + 40]);
assert.ok(at(0.5) > 0.05 && at(6.5) > 0.05, '박 위치에 소리');
assert.ok(at(0.25) < 0.01, '박 사이는 조용');
const slow = renderLoop(s({ bpm: 30, beatsPerBar: 7 }));
assert.equal(slow.bars, 1);
assert.ok(slow.samples.every((x) => Math.abs(x) < 1));

// WAV 파일 머리말
const wav = encodeWav(new Float32Array([0, 1, -1]), 44100);
assert.equal(String.fromCharCode(...wav.slice(0, 4)), 'RIFF');
assert.equal(wav.length, 44 + 6);

// 탭 템포
let tap = tapTempo([], 1000);
assert.equal(tap.bpm, null);
for (const t of [1500, 2000, 2500]) tap = tapTempo(tap.taps, t);
assert.equal(tap.bpm, 120);
tap = tapTempo(tap.taps, 9000); // 오래 쉬면 다시 시작
assert.deepEqual(tap, { taps: [9000], bpm: null });
// 손이 ±15ms씩 흔들려도 8번 두드리면 ±1% 안 (예전 방식은 ±3~4%)
let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
for (const bpm of [60, 92, 128, 175]) {
  for (let trial = 0; trial < 20; trial++) {
    let r = tapTempo([], 10000);
    for (let k = 1; k < 8; k++) r = tapTempo(r.taps, 10000 + k * (60000 / bpm) + rnd() * 30);
    assert.ok(r.bpm !== null && Math.abs(r.bpm - bpm) <= Math.max(1, bpm * 0.01), `탭 ${bpm} → ${r.bpm}`);
  }
}
// 한 박 건너뛰어도 그대로 100
let sk = tapTempo([], 0);
for (const t of [600, 1200, 1800, 3000, 3600]) sk = tapTempo(sk.taps, t);
assert.ok(Math.abs(sk.bpm! - 100) < 0.01, `건너뛴 박 → ${sk.bpm}`);
// 손가락이 튕겨서 두 번 닿음 → 무시
let bo = tapTempo([], 0);
for (const t of [500, 1000, 1500, 1540, 2000]) bo = tapTempo(bo.taps, t);
assert.ok(Math.abs(bo.bpm! - 120) < 0.01, `튕김 → ${bo.bpm}`);
assert.equal(bo.taps.length, 5);
// 빠르기를 확 바꾸면 새로 시작해서 따라감 (120 → 80)
let ch = tapTempo([], 0);
for (const t of [500, 1000, 1500, 2000, 2750, 3500, 4250]) ch = tapTempo(ch.taps, t);
assert.ok(Math.abs(ch.bpm! - 80) < 0.01, `빠르기 바꿈 → ${ch.bpm}`);
// 하나만 크게 어긋난 탭은 빼고 계산
let od = tapTempo([], 0);
for (const t of [500, 1000, 1640, 2000, 2500, 3000]) od = tapTempo(od.taps, t);
assert.ok(Math.abs(od.bpm! - 120) < 0.5, `어긋난 탭 → ${od.bpm}`);

// 저장된 설정 읽기
assert.deepEqual(parseMetronome(null), DEFAULT_METRONOME);
assert.deepEqual(parseMetronome('{"bpm":1000,"beatsPerBar":5,"subdivision":6,"sound":"cowbell","accent":false}'),
  { bpm: 300, beatsPerBar: 5, subdivision: 6, sound: 'cowbell', accent: false, volume: 1 });
assert.equal(parseMetronome('{"volume":0.33}').volume, 0.35); // 음량은 5%씩
assert.equal(parseMetronome('{"volume":"x"}').volume, 1);
assert.deepEqual(parseMetronome('{"beatsPerBar":13,"subdivision":5,"sound":"피아노"}'), DEFAULT_METRONOME);
assert.deepEqual(parseMetronome('깨짐'), DEFAULT_METRONOME);

console.log('메트로놈(연습 도구) 테스트 통과 ✅');
