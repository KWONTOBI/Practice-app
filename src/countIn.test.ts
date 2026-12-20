import { clampBpm, beatMs, countInSchedule, isAccent, parseCountIn, renderCountIn } from './countIn.ts';
import assert from 'node:assert';
assert.equal(clampBpm(10), 40);
assert.equal(clampBpm(300), 240);
assert.equal(clampBpm(99.6), 100);
assert.equal(clampBpm(NaN), 80);
assert.equal(beatMs(60), 1000);
assert.equal(beatMs(120), 500);
assert.deepEqual(countInSchedule({ bpm: 120, beats: 4 }), { beats: [0, 500, 1000, 1500], recordAt: 2000 });
assert.equal(countInSchedule({ bpm: 60, beats: 8 }).recordAt, 8000);
assert.deepEqual([0, 1, 2, 3, 4, 5].map(isAccent), [true, false, false, false, true, false]);
assert.deepEqual(parseCountIn(null), { bpm: 80, beats: 4 });
assert.deepEqual(parseCountIn('깨짐'), { bpm: 80, beats: 4 });
assert.deepEqual(parseCountIn('{"bpm":500,"beats":8}'), { bpm: 240, beats: 8 });
assert.deepEqual(parseCountIn('{"bpm":"빠름","beats":3}'), { bpm: 80, beats: 4 });
// 카운트인 소리 파일: 길이 = 녹음 시작 시각, 박마다 소리가 있음
{
  const sr = 8000;
  const { samples } = renderCountIn({ bpm: 120, beats: 4 }, sr); // 한 박 0.5초, 4박 = 2초
  assert.equal(samples.length, 2 * sr);
  for (let b = 0; b < 4; b++) {
    const at = b * 0.5 * sr;
    const loud = Math.max(...Array.from(samples.slice(at, at + 200), Math.abs));
    const quiet = Math.max(...Array.from(samples.slice(at + 0.3 * sr, at + 0.45 * sr), Math.abs));
    assert.ok(loud > 0.2, `${b + 1}번째 박 소리`);
    assert.ok(quiet < 0.01, `${b + 1}번째 박 뒤는 조용`);
  }
  assert.equal(renderCountIn({ bpm: 60, beats: 8 }, sr).samples.length, 8 * sr);
}
console.log('메트로놈 테스트 통과 ✅');
