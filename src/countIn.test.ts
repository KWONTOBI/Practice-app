import {
  clampBpm, beatMs, countInBeats, countInSchedule, DEFAULT_COUNT_IN, isAccent, parseCountIn, renderClickLoop, renderCountIn,
  type CountInSettings,
} from './countIn.ts';
import assert from 'node:assert';
assert.equal(clampBpm(10), 40);
assert.equal(clampBpm(300), 240);
assert.equal(clampBpm(99.6), 100);
assert.equal(clampBpm(NaN), 80);
assert.equal(beatMs(60), 1000);
assert.equal(beatMs(120), 500);
const s44: CountInSettings = { ...DEFAULT_COUNT_IN, bpm: 120 };
assert.deepEqual(countInSchedule(s44), { beats: [0, 500, 1000, 1500], recordAt: 2000 });
assert.equal(countInSchedule({ bpm: 60, bars: 2, beatsPerBar: 4 }).recordAt, 8000);
// 박자표: 3/4 2마디 = 6박, 7/4 1마디 = 7박
assert.equal(countInBeats({ bars: 2, beatsPerBar: 3 }), 6);
assert.equal(countInSchedule({ bpm: 60, bars: 1, beatsPerBar: 7 }).recordAt, 7000);
assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => isAccent(i)), [true, false, false, false, true, false]);
assert.deepEqual([0, 1, 2, 3, 4, 5].map((i) => isAccent(i, 3)), [true, false, false, true, false, false]);

// 저장값 읽기: 망가진 값은 기본값, 예전 { beats: 8 } → 2마디
assert.deepEqual(parseCountIn(null), DEFAULT_COUNT_IN);
assert.deepEqual(parseCountIn('깨짐'), DEFAULT_COUNT_IN);
assert.deepEqual(parseCountIn('{"bpm":500,"beats":8}'), { ...DEFAULT_COUNT_IN, bpm: 240, bars: 2 });
assert.deepEqual(parseCountIn('{"bpm":"빠름","beats":3}'), DEFAULT_COUNT_IN);
assert.deepEqual(
  parseCountIn('{"bpm":90,"bars":2,"beatsPerBar":6,"subdivision":3,"sound":"wood","click":false,"volume":0.5}'),
  { bpm: 90, bars: 2, beatsPerBar: 6, subdivision: 3, sound: 'wood', click: false, volume: 0.5 },
);
assert.deepEqual(parseCountIn('{"beatsPerBar":9,"subdivision":5,"sound":"x","click":"y","volume":3}'), DEFAULT_COUNT_IN);

const peak = (a: Float32Array, from: number, to: number) => Math.max(...Array.from(a.slice(from, to), Math.abs));
// 카운트인 소리 파일: 길이 = 녹음 시작 시각, 박마다 소리가 있음
{
  const sr = 8000;
  const { samples } = renderCountIn(s44, sr); // 한 박 0.5초, 4박 = 2초
  assert.equal(samples.length, 2 * sr);
  for (let b = 0; b < 4; b++) {
    const at = b * 0.5 * sr;
    assert.ok(peak(samples, at, at + 200) > 0.2, `${b + 1}번째 박 소리`);
    assert.ok(peak(samples, at + 0.3 * sr, at + 0.45 * sr) < 0.01, `${b + 1}번째 박 뒤는 조용`);
  }
  assert.equal(renderCountIn({ ...s44, bpm: 60, bars: 2 }, sr).samples.length, 8 * sr);
  // 셋잇단: 한 박 안에 3번 (0, 1/3, 2/3 박)
  const tri = renderCountIn({ ...s44, bpm: 60, subdivision: 3 }, sr).samples;
  for (const f of [0, 1 / 3, 2 / 3]) assert.ok(peak(tri, Math.round(f * sr), Math.round(f * sr) + 200) > 0.1, `셋잇단 ${f}`);
  assert.ok(peak(tri, Math.round(0.15 * sr), Math.round(0.3 * sr)) < 0.01, '셋잇단 사이는 조용');
  // 6연음: 한 박에 6번
  const six = renderCountIn({ ...s44, bpm: 60, subdivision: 6 }, sr).samples;
  for (let k = 0; k < 6; k++) assert.ok(peak(six, Math.round((k / 6) * sr), Math.round((k / 6) * sr) + 100) > 0.1, `6연음 ${k}`);
}
// 녹음 중 메트로놈: 마디 단위로 끊김 없이 반복, 처음 부분이 카운트인과 같은 박자
{
  const sr = 8000;
  const loop = renderClickLoop({ ...s44, beatsPerBar: 3 }, sr); // 3/4, 한 마디 1.5초
  assert.equal(loop.barSeconds, 1.5);
  assert.ok(loop.seconds >= 8 && Math.abs(loop.seconds / 1.5 - Math.round(loop.seconds / 1.5)) < 1e-6, '마디 단위 길이');
  for (let b = 0; b < 3; b++) assert.ok(peak(loop.samples, b * 0.5 * sr, b * 0.5 * sr + 200) > 0.2, `${b + 1}번째 박`);
}
console.log('메트로놈 테스트 통과 ✅');
