import assert from 'node:assert';
import { bandGain, dbToGain, MAX_IR_SECONDS, mixGains, prepareIr } from './tone/tone.ts';
import {
  CHANNEL_AUTO, CHANNEL_MIX, createMeterWindow, DEFAULT_RIG, dropMissing, effectiveMix, meterAdvice, meterBar, METER_FLOOR_DB, parseRig, rigParams, toDb,
} from './tone/rig.ts';

const SR = 48000;
const energy = (c: Float32Array) => c.reduce((s, x) => s + x * x, 0);

// Rig 설정 읽기: 깨진 값·이상한 값은 기본값
assert.deepEqual(parseRig(null), DEFAULT_RIG);
assert.deepEqual(parseRig('{깨짐'), DEFAULT_RIG);
assert.deepEqual(parseRig('null'), DEFAULT_RIG);
{
  const full = { ...DEFAULT_RIG, on: true, namA: { id: 'a1', lite: true }, namB: { id: 'b1', lite: false }, namMix: 0.25, irId: 'i1',
    irOn: false, irMix: 0.5, inputGainDb: 6, levelDb: -3, monitor: true, channel: 1 };
  assert.deepEqual(parseRig(JSON.stringify(full)), full);
  const bad = parseRig(JSON.stringify({ namMix: 0.3, irMix: 0, inputGainDb: 7, levelDb: 99, channel: 99, namA: 'x', irId: 5, monitor: 'yes' }));
  assert.equal(bad.namMix, 0);
  assert.equal(bad.irMix, 1);
  assert.equal(bad.inputGainDb, 0);
  assert.equal(bad.levelDb, 0);
  assert.equal(bad.channel, CHANNEL_AUTO);
  assert.deepEqual(bad.namA, { id: null, lite: false });
  assert.equal(bad.irId, null);
  assert.equal(bad.monitor, false);
  assert.equal(parseRig(JSON.stringify({ channel: CHANNEL_MIX })).channel, CHANNEL_MIX);
  assert.equal(parseRig(JSON.stringify({ channel: 1.5 })).channel, CHANNEL_AUTO);
  // 꺼짐을 따로 저장하지 않은 옛 값은 NAM·IR 켜짐
  assert.equal(parseRig('{}').namOn, true);
  assert.equal(parseRig('{}').irOn, true);
}

// 🔌 AUv3 효과 설정: 이름표 모양이 맞아야 하고, 옛 값엔 없으면 켜짐·맨 뒤
{
  const au = { id: '61756678-74786d78-494b4d6d', name: 'TONEX', on: false, post: false };
  assert.deepEqual(parseRig(JSON.stringify({ au })).au, au);
  assert.deepEqual(parseRig('{}').au, { id: null, name: '', on: true, post: true });
  assert.deepEqual(parseRig(JSON.stringify({ au: { id: '../x', name: 'evil' } })).au, { id: null, name: '', on: true, post: true });
  assert.equal(parseRig(JSON.stringify({ au: { id: au.id, name: 'x'.repeat(300) } })).au.name.length, 100);
  // 효과를 안 골랐으면 켜짐이어도 엔진엔 꺼짐으로
  assert.equal(rigParams(DEFAULT_RIG, false).auOn, false);
  assert.equal(rigParams({ ...DEFAULT_RIG, au: { ...au, on: true } }, false).auOn, true);
  assert.equal(rigParams({ ...DEFAULT_RIG, au }, false).auPost, false);
}

// 보관함에서 지운 파일은 Rig에서도 빠짐 (Full/Lite 선택은 남김), 바뀐 게 없으면 같은 객체
{
  const r = { ...DEFAULT_RIG, namA: { id: 'a', lite: true }, namB: { id: 'b', lite: false }, irId: 'i' };
  assert.equal(dropMissing(r, () => true), r);
  const d = dropMissing(r, (id) => id === 'b');
  assert.deepEqual(d.namA, { id: null, lite: true });
  assert.deepEqual(d.namB, { id: 'b', lite: false });
  assert.equal(d.irId, null);
}

// A·B 섞기: 한쪽만 있으면 그쪽만
{
  const both = { ...DEFAULT_RIG, namA: { id: 'a', lite: false }, namB: { id: 'b', lite: false }, namMix: 0.75 };
  assert.equal(effectiveMix(both), 0.75);
  assert.equal(effectiveMix({ ...both, namB: { id: null, lite: false } }), 0);
  assert.equal(effectiveMix({ ...both, namA: { id: null, lite: false } }), 1);
  assert.equal(effectiveMix(DEFAULT_RIG), 0);
  assert.deepEqual(rigParams(both, true), { inputGainDb: 0, namOn: true, namMix: 0.75, irOn: true, irMix: 1, levelDb: 0, monitor: true, channel: CHANNEL_AUTO, auOn: false, auPost: true });
}

// 데시벨 미터
assert.equal(toDb(1), 0);
assert.ok(Math.abs(toDb(0.5) + 6.0206) < 1e-3);
assert.equal(toDb(0), METER_FLOOR_DB);
assert.equal(toDb(1e-9), METER_FLOOR_DB);
assert.equal(meterBar(0), 1);
assert.equal(meterBar(-60), 0);
assert.equal(meterBar(-30), 0.5);
assert.equal(meterBar(-100), 0);
assert.equal(meterBar(5), 1);
// 조언: 피크가 크면 먼저 '멀리', 소리 없음 / 작음 / 좋음
assert.equal(meterAdvice(-0.5, -50), 'hot');
assert.equal(meterAdvice(-20, -58), 'silent');
assert.equal(meterAdvice(-20, -45), 'low');
assert.equal(meterAdvice(-6, -20), 'ok');
// 최근 1초(20개)만 봄
{
  const w = createMeterWindow(3);
  assert.equal(w.peakDb(), METER_FLOOR_DB);
  assert.equal(w.rmsDb(), METER_FLOOR_DB);
  w.push(1, 0.5);
  w.push(0.1, 0.5);
  assert.equal(w.peakDb(), 0);
  assert.ok(Math.abs(w.rmsDb() - toDb(0.5)) < 1e-9);
  w.push(0.1, 0.5);
  w.push(0.1, 0.5); // 처음 값(1)은 밀려남
  assert.ok(Math.abs(w.peakDb() + 20) < 1e-9);
  w.reset();
  assert.equal(w.peakDb(), METER_FLOOR_DB);
}

// 섞는 양: 끝은 한쪽만, 가운데는 크기(파워) 그대로
assert.deepEqual(mixGains(0), { dry: 1, wet: 0 });
assert.equal(mixGains(1).dry, 0);
assert.ok(Math.abs(mixGains(1).wet - 1) < 1e-12);
for (const m of [0.25, 0.5, 0.75]) {
  const g = mixGains(m);
  assert.ok(Math.abs(g.dry * g.dry + g.wet * g.wet - 1) < 1e-12, `power ${m}`);
}
assert.deepEqual(mixGains(-1), mixGains(0));
assert.ok(Math.abs(dbToGain(-6) - 0.501) < 0.001);
assert.equal(dbToGain(0), 1);

// IR 다듬기: 잘못된 파일 거르기
assert.deepEqual(prepareIr([], SR), { ok: false, reason: 'empty' });
assert.deepEqual(prepareIr([new Float32Array(0)], SR), { ok: false, reason: 'empty' });
assert.deepEqual(prepareIr([new Float32Array(100)], 0), { ok: false, reason: 'empty' });
assert.deepEqual(prepareIr([new Float32Array(100)], SR), { ok: false, reason: 'silent' });
assert.deepEqual(prepareIr([new Float32Array(MAX_IR_SECONDS * SR + 1).fill(0.1)], SR), { ok: false, reason: 'tooLong' });

// 앞뒤의 완전한 무음만 자르고, 크기는 맞춤
{
  const ir = new Float32Array(SR); // 1초짜리 파일
  const at = 4800; // 0.1초 뒤에 소리 시작
  for (let i = 0; i < 2400; i++) ir[at + i] = 0.5 * Math.exp(-i / 300) * (i % 2 ? -1 : 1);
  const r = prepareIr([ir], SR);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.channels.length, 1);
    const firstLoud = r.channels[0].findIndex((x) => Math.abs(x) > 0.01);
    assert.ok(firstLoud <= 8, `앞 지연이 잘림 (${firstLoud})`);
    assert.ok(r.channels[0].length < 2400 + 16, `뒤 조용한 부분이 잘림 (${r.channels[0].length})`);
    assert.ok(r.ms >= 40 && r.ms <= 51, `길이 ${r.ms}ms`);
    assert.ok(Math.abs(bandGain(r.channels, SR) - 1) < 1e-6, '크기 맞춤');
  }
}

// 톤(주파수 모양)은 그대로: 결과 = 원본 × 숫자 하나. 아주 작은 앞소리(-60dB)·뒤 꼬리도 지우지 않음
{
  const ir = new Float32Array(3000);
  ir[100] = 0.0005; // 본 소리 앞의 아주 작은 소리 (프리링)
  for (let i = 0; i < 2000; i++) ir[200 + i] = 0.8 * Math.exp(-i / 200) * Math.sin(i * 0.7 + 1);
  const r = prepareIr([ir], SR);
  assert.ok(r.ok);
  if (r.ok) {
    const out = r.channels[0];
    assert.equal(Math.abs(out[0]) > 0, true, '작은 앞소리가 남음');
    let checked = 0;
    for (let i = 0; i < out.length; i++) {
      const src = ir[100 + i];
      if (src === 0) { assert.equal(out[i], 0); continue; }
      assert.ok(Math.abs(out[i] / src - r.gain) < 1e-4 * r.gain, `샘플 ${i}: 비율이 다름`);
      checked++;
    }
    assert.ok(checked > 1500, `비교한 샘플 ${checked}`);
    assert.ok(out.length >= 2000, `꼬리가 남음 (${out.length})`);
  }
}

// '아무것도 안 하는' IR(딱 한 번 '틱')은 소리를 그대로 둠
{
  const r = prepareIr([new Float32Array([0, 0, 0.3, 0, 0])], SR);
  assert.ok(r.ok);
  if (r.ok) {
    assert.ok(Math.abs(Math.max(...r.channels[0].map(Math.abs)) - 1) < 1e-6, '틱 하나 → 크기 1');
    assert.ok(Math.abs(bandGain(r.channels, SR) - 1) < 1e-9);
  }
}
// 대역 크기 계산 확인: 반으로 줄이는 IR → 0.5, 2샘플 평균 → 저음 쪽은 거의 1
assert.ok(Math.abs(bandGain([new Float32Array([0.5])], SR) - 0.5) < 1e-12);
assert.ok(bandGain([new Float32Array([0.5, 0.5])], SR) > 0.95);

// 큰 파일·작은 파일 모두 같은 크기로
{
  const quiet = new Float32Array(500).map((_, i) => 0.01 * Math.exp(-i / 50));
  const loud = new Float32Array(500).map((_, i) => 0.9 * Math.exp(-i / 50));
  const a = prepareIr([quiet], SR);
  const b = prepareIr([loud], SR);
  assert.ok(a.ok && b.ok);
  if (a.ok && b.ok) assert.ok(Math.abs(energy(a.channels[0]) / energy(b.channels[0]) - 1) < 1e-6);
}

// 스테레오는 두 채널 같은 길이, 3채널 이상은 앞 2개만, 큰 쪽 채널 기준으로 크기 맞춤
{
  const L = new Float32Array(300).map((_, i) => (i === 10 ? 1 : 0));
  const R = new Float32Array(300).map((_, i) => (i === 12 ? 0.5 : 0));
  const C = new Float32Array(300).map((_, i) => (i === 5 ? 1 : 0));
  const r = prepareIr([L, R, C], SR);
  assert.ok(r.ok);
  if (r.ok) {
    assert.equal(r.channels.length, 2);
    assert.equal(r.channels[0].length, r.channels[1].length);
    assert.ok(Math.abs(bandGain(r.channels, SR) - 1) < 1e-6);
    assert.ok(r.channels.every((c) => c.every(Number.isFinite)));
    assert.ok(energy(r.channels[1]) > 0.2, '짧은 IR의 마지막 소리도 남음');
  }
}

console.log('톤(IR) 테스트 통과 ✅');
