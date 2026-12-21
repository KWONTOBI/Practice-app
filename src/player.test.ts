import assert from 'node:assert';
import {
  bpmAtRate, clampRate, createEnvelopeCollector, createStreamCollector, snapSampleRate, detectBpm, EMPTY_LOOP, onsetEnvelope, fmtTime, fmtTimeFine,
  loopJumpTarget, nudgeLoop, setLoopA, setLoopB,
} from './player/practice.ts';
import { seededRandom } from './audio/dsp.ts';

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

// 박자 찾기: 킥·스네어·하이햇 드럼 + 잡음으로 만든 테스트 곡
function drumTrack(bpm: number, seconds: number, sr: number, swingNoise = 0.003) {
  const rand = seededRandom(bpm);
  const out = new Float32Array(Math.floor(seconds * sr));
  const beat = 60 / bpm;
  const hit = (t0: number, kind: 'kick' | 'snare' | 'hat', amp: number) => {
    const s0 = Math.floor((t0 + (rand() - 0.5) * swingNoise) * sr);
    const len = Math.floor(sr * (kind === 'kick' ? 0.25 : kind === 'snare' ? 0.15 : 0.04));
    for (let i = 0; i < len && s0 + i < out.length; i++) {
      const t = i / sr;
      const v = kind === 'kick' ? Math.sin(2 * Math.PI * (60 + 80 * Math.exp(-t * 30)) * t) * Math.exp(-t * 12)
        : kind === 'snare' ? (rand() * 2 - 1) * Math.exp(-t * 25)
        : (rand() * 2 - 1) * Math.exp(-t * 90);
      out[s0 + i] += amp * v;
    }
  };
  for (let b = 0; b * beat < seconds; b++) {
    hit(b * beat, b % 2 === 0 ? 'kick' : 'snare', 0.6);
    hit(b * beat, 'hat', 0.2);
    hit(b * beat + beat / 2, 'hat', 0.15);
  }
  for (let i = 0; i < out.length; i++) out[i] += 0.05 * Math.sin(2 * Math.PI * 220 * i / sr) + (rand() - 0.5) * 0.02; // 깔린 소리
  return out;
}
for (const bpm of [95, 110, 128, 140]) {
  const r = detectBpm(onsetEnvelope(drumTrack(bpm, 15, 22050), 22050));
  assert.ok(r, `${bpm}: 못 찾음`);
  assert.ok(Math.abs(r!.bpm - bpm) <= 1, `${bpm}BPM → ${r!.bpm}`);
}
// 아주 느린 곡은 8분음표 하이햇 때문에 두 배로 들릴 수 있음 → 화면의 ÷2 버튼으로 고침
const slow = detectBpm(onsetEnvelope(drumTrack(72, 15, 22050), 22050))!;
assert.ok(Math.abs(slow.bpm - 72) <= 1 || Math.abs(slow.bpm / 2 - 72) <= 1, `72 → ${slow.bpm}`);
// 아주 빠른 곡은 절반(하프타임)으로 들릴 수 있음 → 화면의 ×2 버튼으로 고침
const fast = detectBpm(onsetEnvelope(drumTrack(174, 15, 22050), 22050))!;
assert.ok(Math.abs(fast.bpm - 174) <= 1 || Math.abs(fast.bpm * 2 - 174) <= 1, `174 → ${fast.bpm}`);
assert.equal(detectBpm(onsetEnvelope(drumTrack(120, 2, 22050), 22050)), null, '너무 짧으면 null');

// 재생하면서 조각조각 들어오는 경우 (조각 1024개, 시각만 알려줌)
const sr = 44100;
const song = drumTrack(110, 14, sr);
const col = createEnvelopeCollector();
for (let s = 0; s + 1024 <= song.length; s += 1024) col.push(song.subarray(s, s + 1024), s / sr + 3.0);
col.push(song.subarray(0, 1024), 1.0); // 되감긴 조각은 무시
assert.ok(col.seconds() > 13.9);
const r = detectBpm(col.envelope());
assert.ok(r && Math.abs(r.bpm - 110) <= 1, `조각 모으기 110 → ${r?.bpm}`);

// 아이폰처럼 시각 정보가 없는 경우: 받은 시각(밀리초, 조금씩 들쭉날쭉)만으로 계산
assert.equal(snapSampleRate(44900), 44100);
assert.equal(snapSampleRate(47100), 48000);
assert.equal(snapSampleRate(30000), 30000, '흔한 값과 멀면 그대로');
assert.equal(snapSampleRate(0), 0);
const rand = seededRandom(7);
for (const [bpm, rate, chunk] of [[96, 44100, 4096], [128, 48000, 4800], [140, 22050, 1000]] as const) {
  const track = drumTrack(bpm, 14, rate);
  const st = createStreamCollector();
  for (let s = 0; s + chunk <= track.length; s += chunk) {
    const jitter = (rand() - 0.5) * 30; // ±15ms 늦거나 빨리 도착
    st.push(track.subarray(s, s + chunk), 5000 + (s / rate) * 1000 + jitter);
  }
  assert.equal(st.sampleRate(), rate, `샘플 속도 ${rate} → ${st.sampleRate()}`);
  assert.ok(st.seconds() > 13.5, `${bpm}: 길이 ${st.seconds()}`);
  const got = detectBpm(st.envelope());
  assert.ok(got && Math.abs(got.bpm - bpm) <= 1, `아이폰식 ${bpm} → ${got?.bpm}`);
}
assert.equal(createStreamCollector().envelope().length, 0, '빈 것');

console.log('플레이어 테스트 통과 ✅');
