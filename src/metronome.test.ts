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

// 저장된 설정 읽기
assert.deepEqual(parseMetronome(null), DEFAULT_METRONOME);
assert.deepEqual(parseMetronome('{"bpm":1000,"beatsPerBar":5,"subdivision":6,"sound":"cowbell","accent":false}'),
  { bpm: 300, beatsPerBar: 5, subdivision: 6, sound: 'cowbell', accent: false });
assert.deepEqual(parseMetronome('{"beatsPerBar":13,"subdivision":5,"sound":"피아노"}'), DEFAULT_METRONOME);
assert.deepEqual(parseMetronome('깨짐'), DEFAULT_METRONOME);

console.log('메트로놈(연습 도구) 테스트 통과 ✅');
