import assert from 'node:assert';
import { centsBetween, clampA4, midiToFreq, nearestNote, noteLabel, parseNote, solfege } from './tuner/notes.ts';
import { closestString, DEFAULT_TUNER, findTuning, INSTRUMENTS, parseTuner, TUNINGS, tuningMidis } from './tuner/tunings.ts';
import { analyzePoly, createPitchSmoother, detectPitch } from './tuner/pitch.ts';
import { createChannelPicker, levelBar } from './tuner/channels.ts';
import { createRing, decimate, REF_TONES, rms, seededRandom, sineRefFreq, synthPluck, synthRef } from './audio/dsp.ts';

// 음 이름 계산
assert.equal(parseNote('A4'), 69);
assert.equal(parseNote('E2'), 40);
assert.equal(parseNote('Eb2'), 39);
assert.equal(parseNote('D♭3'), 49);
assert.equal(parseNote('F#3'), 54);
assert.equal(parseNote('B0'), 23);
assert.equal(parseNote('H2'), null);
assert.equal(noteLabel(40), 'E2');
assert.equal(noteLabel(39, true), 'E♭2');
assert.equal(solfege(69), '라');
assert.ok(Math.abs(midiToFreq(40) - 82.4069) < 0.001);
assert.ok(Math.abs(midiToFreq(69, 442) - 442) < 1e-9);
assert.deepEqual(nearestNote(440), { midi: 69, cents: 0 });
assert.ok(Math.abs(nearestNote(445).cents - centsBetween(445, 440)) < 1e-9);
assert.equal(clampA4(500), 450);
assert.equal(clampA4(NaN), 440);

// 튜닝 목록: 모든 음이 읽히고, 줄 수가 맞는지
const STRINGS: Record<string, number> = { guitar6: 6, guitar7: 7, bass4: 4, bass5: 5, ukulele: 4, chromatic: 0 };
for (const inst of INSTRUMENTS) {
  for (const t of TUNINGS[inst.id]) {
    assert.equal(tuningMidis(t).length, STRINGS[inst.id], `${inst.label} ${t.name}`);
  }
}
const names = TUNINGS.guitar6.map((t) => t.name).join(',');
for (const want of ['드롭 D', '하프 다운', '오픈 G', 'DADGAD']) assert.ok(names.includes(want), want);
assert.deepEqual(tuningMidis(findTuning('guitar6', 'dropD')!), [38, 45, 50, 55, 59, 64]);
assert.equal(findTuning('guitar6', '없는튜닝')!.id, 'std');
assert.equal(closestString([40, 45, 50, 55, 59, 64], 44.6), 1);

// 테스트용 소리: 배음이 섞인 줄 소리
const rand = seededRandom(7);
function pluck(freqs: number[], sr: number, seconds: number, noise = 0.01) {
  const out = new Float32Array(Math.floor(sr * seconds));
  for (const f of freqs) {
    const phases = [0, 1, 2, 3, 4].map(() => rand() * Math.PI * 2);
    for (let i = 0; i < out.length; i++) {
      const t = i / sr;
      const env = Math.exp(-t * 0.8);
      let v = 0;
      for (let h = 1; h <= 5; h++) v += Math.sin(2 * Math.PI * f * h * t + phases[h - 1]) / h;
      out[i] += (0.15 * env * v);
    }
  }
  for (let i = 0; i < out.length; i++) out[i] += (rand() - 0.5) * noise;
  return out;
}

// 한 줄씩: 48kHz → 2배 줄여 24kHz, 2048개 창으로 E2(82Hz), A4(440), 5현 베이스 B0(31Hz)
for (const [f, label] of [[82.41, 'E2'], [440, 'A4'], [110 * 2 ** (13 / 1200), 'A2 +13c'], [30.87, 'B0']] as const) {
  const raw = pluck([f], 48000, 0.25);
  const sr = 24000;
  const win = f < 40 ? 4096 : 2048;
  const r = detectPitch(decimate(raw, 2).subarray(0, win), sr, 25, 1500);
  assert.ok(r, `${label} 못 찾음`);
  const c = centsBetween(r!.freq, f);
  assert.ok(Math.abs(c) < 3, `${label}: ${c.toFixed(2)}센트 오차`);
}
assert.equal(detectPitch(new Float32Array(2048), 24000), null, '조용하면 null');

// 폴리: 표준 튜닝에서 2번 줄(A) +12센트, 4번 줄(G) -20센트 틀어진 기타를 한 번에 치기
const std = tuningMidis(findTuning('guitar6', 'std')!).map((m) => midiToFreq(m));
const detune = [0, 12, 0, -20, 0, 0];
const played = std.map((f, i) => f * 2 ** (detune[i] / 1200));
const sr = 12000;
const chord = decimate(pluck(played, 48000, 1.4), 4).subarray(0, 16384);
const poly = analyzePoly(chord, sr, std);
poly.forEach((p, i) => {
  assert.ok(p.cents !== null, `${i + 1}번째 줄 안 들림`);
  assert.ok(Math.abs(p.cents! - detune[i]) < 4, `줄 ${i}: 기대 ${detune[i]}, 측정 ${p.cents!.toFixed(1)}`);
});
// 베이스 4현 폴리
const bass = tuningMidis(findTuning('bass4', 'std')!).map((m) => midiToFreq(m));
const bassPoly = analyzePoly(decimate(pluck(bass.map((f, i) => f * 2 ** ([8, 0, -6, 0][i] / 1200)), 48000, 1.4), 4).subarray(0, 16384), sr, bass);
bassPoly.forEach((p, i) => assert.ok(Math.abs(p.cents! - [8, 0, -6, 0][i]) < 5, `베이스 줄 ${i}: ${p.cents}`));
// 3줄만 치면 G줄은 "안 들림" (B3·E4는 E2의 3·4배음과 거의 같은 음이라 구별 불가 → 검사 안 함)
const partial = analyzePoly(decimate(pluck([std[0], std[1], std[2]], 48000, 1.4), 4).subarray(0, 16384), sr, std);
assert.ok(partial[0].cents !== null && partial[2].cents !== null, '친 줄은 들림');
assert.ok(partial[3].cents === null, `안 친 줄은 null: ${partial.map((p) => p.cents?.toFixed(1)).join(',')}`);
assert.ok(analyzePoly(new Float32Array(16384), sr, std).every((p) => p.cents === null));

// 고리 저장통: 최근 것만 순서대로
const ring = createRing(5);
ring.push([1, 2, 3]); ring.push([4, 5, 6, 7]);
assert.deepEqual([...ring.latest(5)], [3, 4, 5, 6, 7]);
assert.deepEqual([...ring.latest(2)], [6, 7]);
assert.equal(ring.size, 5);
// 기준음을 튜너가 그대로 알아듣는지
const ref = synthPluck(110, 24000, 0.5);
assert.ok(Math.abs(centsBetween(detectPitch(ref.subarray(2000, 4048), 24000)!.freq, 110)) < 2);

// 저장된 설정 읽기
assert.deepEqual(parseTuner(null), DEFAULT_TUNER);
assert.deepEqual(parseTuner('{"instrument":"bass5","tuningId":"std","a4":442,"mode":"poly"}'), { instrument: 'bass5', tuningId: 'std', a4: 442, mode: 'poly', tone: 'pluck' }, '예전 설정(음색 없음)은 줄 튕기기');
assert.deepEqual(parseTuner('{"instrument":"bass4","tuningId":"openG","a4":999}'), { instrument: 'bass4', tuningId: 'std', a4: 440, mode: 'single', tone: 'pluck' });
assert.equal(parseTuner('{"instrument":"chromatic","mode":"poly"}').mode, 'single', '크로매틱은 폴리 불가');
assert.deepEqual(parseTuner('깨짐'), DEFAULT_TUNER);

// 작게 친 기타(소리 크기 0.004 정도)도 잡혀야 함
{
  const quiet = synthPluck(110, 24000, 0.2).map((v) => v * 0.012);
  assert.ok(rms(quiet.subarray(0, 2048)) < 0.008, "예전 기준(0.008)이면 무시되던 크기");
  const r = detectPitch(quiet.subarray(0, 2048), 24000);
  assert.ok(r && Math.abs(r.freq - 110) < 0.5 && r.clarity > 0.85, `작은 소리 → ${r?.freq}`);
}

// 기준음 음색 4가지: 모두 같은 음 높이로 들려야 함 (튜너로 재 보면 ±3센트 안). 사인파는 옥타브를 올려서 같은 음 이름
assert.equal(sineRefFreq(82.41), 82.41 * 4);
assert.equal(sineRefFreq(110), 440);
assert.equal(sineRefFreq(659.26), 659.26);
for (const tone of REF_TONES) {
  for (const f of [82.41, 220, 659.26]) {
    const y = synthRef(tone, f, 24000, 1.2);
    const peak = Math.max(...Array.from(y.subarray(0, 24000), Math.abs));
    assert.ok(y.length === 28800 && peak <= 0.99, `${tone} 크기`);
    if (tone === 'sine') assert.ok(peak > 0.95, '사인파는 최대한 크게');
    const r = detectPitch(y.subarray(12000, 12000 + 4096), 24000);
    const want = tone === 'sine' ? sineRefFreq(f) : f;
    assert.ok(r && Math.abs(centsBetween(r.freq, want)) < 3, `${tone} ${f}Hz → ${r?.freq}`);
    assert.ok(Math.abs(centsBetween(r!.freq, f) % 1200) < 3, `${tone}: 음 이름이 같아야 함`);
  }
}
// ── 음 높이 안정화: 한 번 튀는 값·옥타브 실수는 무시하고, 진짜 음이 바뀌면 따라감 ──
{
  const sm = createPitchSmoother();
  const at = (f: number, clarity = 0.95) => ({ freq: f, clarity });
  let t = 0;
  let out: number | null = null;
  for (const f of [110.1, 109.9, 110.2, 110, 109.8]) out = sm.push(at(f), (t += 90));
  assert.ok(out && Math.abs(out - 110) < 0.3, `안정된 음 → ${out}`);
  out = sm.push(at(220.2), (t += 90)); // 옥타브 실수
  assert.ok(out && Math.abs(out - 110) < 0.3, `옥타브 실수 접기 → ${out}`);
  out = sm.push(at(131), (t += 90)); // 한 번 튐
  assert.ok(out && Math.abs(out - 110) < 0.3, `한 번 튄 값 무시 → ${out}`);
  out = sm.push(at(110.4, 0.65), (t += 90)); // 조금 지저분해도 같은 음이면 믿음
  assert.ok(out && Math.abs(out - 110) < 0.5);
  assert.equal(sm.push(at(147, 0.7), (t += 90)), null, '지저분한 새 음은 아직 안 믿음 (화면은 직전 값 유지)');
  sm.push(at(146.8), (t += 90));
  out = sm.push(at(146.9), (t += 90));
  assert.ok(out && Math.abs(out - 146.85) < 0.2, `음이 바뀌면 따라감 → ${out}`);
  assert.equal(sm.push(null, (t += 90)), null);
  out = sm.push(at(82.4), (t += 1000)); // 쉬었다가 새 줄
  assert.ok(out && Math.abs(out - 82.4) < 0.01, '쉬었다 치면 바로 새 음');
}

// ── 오디오 인터페이스: 소리가 들어오는 채널을 자동으로 고름 ──
{
  const picker = createChannelPicker();
  const guitar = synthPluck(110, 48000, 0.5);
  const inter = (a: Float32Array, b: Float32Array) => {
    const out = new Float32Array(a.length * 2);
    for (let i = 0; i < a.length; i++) { out[i * 2] = a[i]; out[i * 2 + 1] = b[i]; }
    return out;
  };
  const hiss = seededRandom(3);
  const quietNoise = (n: number) => Float32Array.from({ length: n }, () => (hiss() - 0.5) * 0.0004);
  let mono = new Float32Array(0);
  for (let k = 0; k < 5; k++) {
    const part = guitar.subarray(k * 4800, (k + 1) * 4800);
    mono = picker.pick(inter(quietNoise(4800), part), 2); // 기타는 2번 입력
  }
  assert.equal(picker.channel, 1, '2번 입력을 골라야 함');
  assert.equal(mono.length, 4800);
  const r = detectPitch(decimate(mono, 2).subarray(0, 2048), 24000);
  assert.ok(r && Math.abs(r.freq - 110) < 0.5, `2번 입력 기타 → ${r?.freq}`);
  // 양쪽이 같은 소리(모노 마이크를 2채널로 받은 것)면 1번 그대로
  const same = createChannelPicker();
  for (let k = 0; k < 5; k++) same.pick(inter(guitar.subarray(0, 4800), guitar.subarray(0, 4800)), 2);
  assert.equal(same.channel, 0);
  // 채널 1개면 그대로
  const one = new Float32Array([0.1, 0.2]);
  assert.equal(createChannelPicker().pick(one, 1), one);
  assert.equal(levelBar(1), 1);
  assert.equal(levelBar(0.001), 0);
  assert.equal(levelBar(0), 0);
  assert.ok(Math.abs(levelBar(0.0316) - 0.5) < 0.01);
}

assert.equal(parseTuner(JSON.stringify({ tone: 'violin' })).tone, 'violin');
assert.equal(parseTuner(JSON.stringify({ tone: 'kazoo' })).tone, 'pluck', '모르는 음색은 기본값');

console.log('튜너 테스트 통과 ✅');
