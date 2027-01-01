import assert from 'node:assert';
import { bandGain, dbToGain, MAX_IR_SECONDS, mixGains, prepareIr } from './tone/tone.ts';
import {
  AU_SILENT_TICKS, CHANNEL_AUTO, CHANNEL_MIX, channelLabel, createElsewhereCheck, createMeterWindow, createSilentCheck, DEFAULT_RIG, dropMissing, effectiveMix, ELSEWHERE_TICKS, heardChannels, MAX_CHANNEL, meterAdvice, meterBar, METER_FLOOR_DB, MicDenied, parseRig, rigParams, shouldAskUsb, toDb, usableAu,
  type RigSettings,
} from './tone/rig.ts';
import { createRigHost } from './tone/rigHost.ts';
import type { LiveHandlers, RigFiles, RigLive } from './tone/live';
import { DEFAULT_FX, DELAY_MAX_MS, DELAY_MIN_MS, delayKnob, delayMsAt, delayMsOf, FX_COUNT, fxAfter, fxBefore, fxValues, parseFx, type FxSettings } from './tone/fx.ts';
import {
  applyTone, beforeId, isToneId, makeTone, MAX_TONES, mergeTones, NO_TONES, nextToneNumber, parseToneList, parseTones, putTone, renameTone, resolveTone, sameTone, type Tone,
} from './tone/tones.ts';
import type { Library } from './library/library.ts';
import { snapKnob } from './audio/volume.ts';

const SR = 48000;
const energy = (c: Float32Array) => c.reduce((s, x) => s + x * x, 0);

// 입력 채널: 자동이 듣는 채널 (엔진이 알려 준 대로, 모르면 3개 이상일 때 1·2번만)
assert.deepEqual(heardChannels(1), [0]);
assert.deepEqual(heardChannels(2), [0, 1]);
assert.deepEqual(heardChannels(16), [0, 1]);
assert.deepEqual(heardChannels(16, [0, 1, 8]), [0, 1, 8]);
assert.deepEqual(heardChannels(16, []), [0, 1]);
// 채널 단추 글자: 이름이 뜻이 있을 때만 붙임
assert.equal(channelLabel(0), '1');
assert.equal(channelLabel(2, 'MON L', 'Studio Box'), '3 · MON L');
assert.equal(channelLabel(0, 'MIC/LINE/HIZ 1', 'Studio Box'), '1 · MIC/LINE/HIZ 1');
assert.equal(channelLabel(1, 'Input 2'), '2');
assert.equal(channelLabel(1, '입력 2'), '2');
assert.equal(channelLabel(1, 'Studio Box 2', 'Studio Box'), '2');
assert.equal(channelLabel(1, 'Studio Box - 2', 'Studio Box'), '2');
assert.equal(channelLabel(0, 'iPhone 마이크', 'iPhone 마이크'), '1');
assert.equal(channelLabel(4, '정말 아주 긴 이름이 붙어 있는 가상 채널 하나'), '5 · 정말 아주 긴 이름이 붙어 있는 가상');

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
  assert.deepEqual(rigParams(both, true), { inputGainDb: 0, namOn: true, namMix: 0.75, irOn: true, irMix: 1, levelDb: 0, monitor: true, channel: CHANNEL_AUTO, auOn: false, auPost: true, fx: fxValues(DEFAULT_FX) });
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

// 🔊 소리 켜 두기(live): 새 설정은 꺼짐, 예전에 파일을 골라 켜 뒀던 사람은 켜짐으로 이어받음
{
  assert.equal(parseRig('{}').live, false);
  const picked = { on: true, namA: { id: 'a1', lite: false } };
  assert.equal(parseRig(JSON.stringify(picked)).live, true);
  assert.equal(parseRig(JSON.stringify({ ...picked, on: false })).live, false);
  assert.equal(parseRig(JSON.stringify({ on: true })).live, false, '고른 게 없으면 저절로 켜지 않음');
  assert.equal(parseRig(JSON.stringify({ ...picked, live: false })).live, false, '직접 끈 것은 그대로');
}

// 🔇 이펙트 무음 찾기: 소리가 들어가는데 3초 동안 하나도 안 나오면 알림, 나오면 바로 풀림
{
  const p = createElsewhereCheck();
  const ticks = (n: number, m: { peak: number; other?: number }) => { let at = null; for (let i = 0; i < n; i++) at = p.push(m); return at; };
  assert.equal(ticks(500, { peak: 0 }), null, '알려 주지 않는 기기(웹·옛 빌드)');
  assert.equal(ticks(ELSEWHERE_TICKS - 1, { peak: 0, other: 2 }), null);
  assert.equal(ticks(1, { peak: 0, other: 2 }), 2);
  p.reset();
  assert.equal(ticks(500, { peak: 0, other: MAX_CHANNEL + 1 }), null, '고를 수 없는 번호');
  assert.equal(ticks(1, { peak: 0.1, other: -1 }), null);
  assert.equal(ticks(500, { peak: 0, other: 2 }), null, '제대로 꽂은 것을 이미 앎');
  const c = createSilentCheck();
  for (let i = 0; i < AU_SILENT_TICKS * 2; i++) assert.equal(c.push({ auIn: 0.001, auOut: 0 }), false, '연주를 안 하면 알리지 않음');
  let hit = false;
  for (let i = 0; i < AU_SILENT_TICKS; i++) hit = c.push({ auIn: 0.2, auOut: 0 });
  assert.equal(hit, true);
  assert.equal(c.push({ auIn: 0.2, auOut: 0.1 }), false);
}

// 톤브릿지는 AUv3로 쓸모가 없어서 목록에서 빼고, 골라 둔 것도 비움. 다른 이펙트는 그대로
{
  assert.equal(usableAu({ name: 'ToneBridge', maker: 'Ultimate Guitar' }), false);
  assert.equal(usableAu({ name: 'Tone Bridge Guitar Effects' }), false);
  assert.equal(usableAu({ name: 'TONEX', maker: 'IK Multimedia' }), true);
  const saved = (name: string) => parseRig(JSON.stringify({ ...DEFAULT_RIG, au: { id: '61756678-12345678-abcdef01', name, on: true, post: true } })).au;
  assert.deepEqual([saved('ToneBridge').id, saved('ToneBridge').name], [null, '']);
  assert.deepEqual([saved('TH-U').id, saved('TH-U').name], ['61756678-12345678-abcdef01', 'TH-U']);
}

// 🎛 이펙터 설정: 깨진 값은 기본값, 처음엔 다 꺼짐
{
  assert.deepEqual(parseFx(undefined), DEFAULT_FX);
  assert.deepEqual(parseRig('{}').fx, DEFAULT_FX, '이펙터가 없던 때 저장한 값');
  assert.ok(!fxBefore(DEFAULT_FX) && !fxAfter(DEFAULT_FX));
  const mine: FxSettings = {
    gate: { on: true, amount: 0.7 }, comp: { on: true, sustain: 0.1, level: 0.9 }, wah: { on: false, sens: 0, peak: 1 }, chorus: { on: true, rate: 0.2, depth: 0.3, mix: 0.4 },
    delay: { on: true, type: 'pingpong', ms: 451, repeat: 0.6, mix: 0.5 }, reverb: { on: true, type: 'plate', size: 0.8, mix: 0.25 },
  };
  assert.deepEqual(parseRig(JSON.stringify({ fx: mine })).fx, mine);
  const bad = parseFx({ gate: 3, comp: { on: 'yes', sustain: 9, level: null }, delay: { on: true, type: 'x', ms: 99999, repeat: -1 }, reverb: { type: 'hall', size: NaN } });
  assert.deepEqual(bad, { ...DEFAULT_FX, comp: { on: false, sustain: 1, level: 0.5 }, delay: { ...DEFAULT_FX.delay, on: true, ms: DELAY_MAX_MS, repeat: 0 }, reverb: { ...DEFAULT_FX.reverb, type: 'hall' } });
  // 엔진에 넘기는 순서 (C++의 FxParam)
  assert.deepEqual(fxValues(mine), [1, 0.7, 1, 0.1, 0.9, 0, 0, 1, 1, 0.2, 0.3, 0.4, 1, 451, 0.6, 0.5, 3, 0.8, 0.25]);
  assert.equal(fxValues(DEFAULT_FX).length, FX_COUNT);
  assert.deepEqual([fxValues(DEFAULT_FX)[12], fxValues(DEFAULT_FX)[16]], [0, 0], '끄면 종류 0');
  assert.deepEqual([fxBefore({ ...DEFAULT_FX, wah: mine.wah }), fxBefore({ ...DEFAULT_FX, gate: mine.gate }), fxAfter({ ...DEFAULT_FX, reverb: mine.reverb })], [false, true, true]);
  // 딜레이 간격 노브: +를 계속 누르면 끝까지 가고, −로 돌아옴 (중간에 걸리지 않음)
  const step = (ms: number, d: number) => delayMsAt(snapKnob(delayKnob(ms) + d, 0.01));
  let ms = DELAY_MIN_MS, n = 0;
  for (; ms < DELAY_MAX_MS; n++) { const next = step(ms, 0.01); assert.ok(next > ms, `${ms} → ${next}`); ms = next; }
  for (; ms > DELAY_MIN_MS; n--) { const next = step(ms, -0.01); assert.ok(next < ms, `${ms} → ${next}`); ms = next; }
  assert.equal(n, 0);
  assert.deepEqual([120, 60, 40, 30, 300, 2000].map(delayMsOf), [500, 1000, 750, 1000, 200, DELAY_MIN_MS], '한 박 길이, 너무 길면 반으로');
}

// 🎚 내 톤: 저장 → 읽기 → 바꾸기
{
  const it = (id: string, kind: 'nam' | 'ir', name: string) => ({ id, kind, name, folderId: null, tagIds: [] }) as never;
  const lib = { items: [it('n1', 'nam', '클린'), it('n2', 'nam', '크런치'), it('i1', 'ir', '4x12')], folders: [], tags: [] } as unknown as Library;
  const au = { id: '61756678-74786d78-494b4d6d', name: 'TONEX', on: true, post: false };
  const rig: RigSettings = { ...DEFAULT_RIG, on: true, live: true, channel: 1, namA: { id: 'n1', lite: true }, irId: 'i1', irMix: 0.5, levelDb: 3, inputGainDb: 6, au,
    fx: { ...DEFAULT_FX, reverb: { on: true, type: 'hall', size: 0.9, mix: 0.5 } } };
  const tone = makeTone(rig, lib, 't-1', '솔로');
  assert.deepEqual(tone.files, { namA: '클린', ir: '4x12' });
  assert.ok(!('channel' in tone.rig) && !('live' in tone.rig) && !('on' in tone.rig), '장비·상황에 따른 값은 톤에 안 들어감');
  assert.deepEqual(parseToneList(JSON.parse(JSON.stringify([tone]))), [tone], '저장했다 읽어도 그대로');

  const other: RigSettings = { ...DEFAULT_RIG, channel: 2, live: true, monitor: true };
  const on = applyTone(other, tone, lib, true);
  assert.deepEqual([on.namA.id, on.irId, on.levelDb, on.fx.reverb.type, on.au.id, on.toneId], ['n1', 'i1', 3, 'hall', au.id, 't-1']);
  assert.deepEqual([on.channel, on.live, on.monitor, on.on], [2, true, true, false], '입력 채널·소리 켜기·녹음 방식은 그대로');
  assert.equal(sameTone(on, tone, lib, true), true);
  assert.equal(sameTone({ ...on, levelDb: 0 }, tone, lib, true), false);
  assert.equal(sameTone({ ...on, fx: { ...on.fx, reverb: { ...on.fx.reverb, mix: 0.6 } } }, tone, lib, true), false);
  assert.equal(sameTone({ ...on, namB: { id: null, lite: true }, namMix: 0.75 }, tone, lib, true), true, '빈 칸의 Lite·섞는 양은 소리와 상관없음');
  // 외부 이펙트를 못 쓰는 기기: 빼고 쓰고, 그래서 '바뀜'이라고 하지도 않음
  const noAu = applyTone(other, tone, lib, false);
  assert.equal(noAu.au.id, null);
  assert.equal(sameTone(noAu, tone, lib, false), true);

  // 파일을 지웠다가 같은 이름으로 다시 넣음 / 아예 없음
  const again = { ...lib, items: [it('new', 'nam', '클린'), it('x', 'nam', '4x12')] } as Library;
  const r = resolveTone(tone, again, true);
  assert.deepEqual([r.rig.namA, r.rig.irId, r.missing], [{ id: 'new', lite: true }, null, ['4x12']], '이름으로 찾되 종류가 같아야 함');
  assert.equal(sameTone(applyTone(other, tone, again, true), tone, again, true), true);

  // 목록 고치기
  const list = [tone, { ...tone, id: 't-2', name: '톤 1' }];
  assert.equal(nextToneNumber(list, (n) => `톤 ${n}`), 2);
  assert.equal(putTone(list, { ...tone, name: '새 솔로' })[0].name, '새 솔로');
  assert.deepEqual(renameTone(list, 't-2', '  클린 톤 ').map((x) => x.name), ['솔로', '클린 톤']);
  assert.equal(renameTone(list, 't-2', '   '), list, '빈 이름으로는 안 바뀜');
  const many: Tone[] = Array.from({ length: MAX_TONES }, (_, i) => ({ ...tone, id: `m-${i}` }));
  assert.equal(putTone(many, tone), many, '꽉 차면 안 늘어남');
  assert.deepEqual(mergeTones(list, [{ ...tone, name: '백업' }, { ...tone, id: 't-3' }]).map((x) => `${x.id} ${x.name}`), ['t-1 솔로', 't-2 톤 1', 't-3 솔로'], '이 폰의 톤이 이김');
  assert.equal(mergeTones(many, [tone]).length, MAX_TONES);
  // 되돌리기 자리는 번갈아 (이펙트 노브 파일이 겹치지 않게)
  assert.equal(beforeId(NO_TONES), 'before-1');
  assert.equal(beforeId({ list, before: { ...tone, id: 'before-1', from: null } }), 'before-2');

  // 깨진 저장값
  assert.deepEqual(parseTones(null), NO_TONES);
  assert.deepEqual(parseTones('{깨짐'), NO_TONES);
  assert.deepEqual(parseTones('null'), NO_TONES);
  assert.deepEqual(parseTones(JSON.stringify({ list, before: { ...tone, id: 'before-1', from: 't-2' } })), { list, before: { ...tone, id: 'before-1', from: 't-2' } });
  assert.deepEqual(parseToneList([null, 3, tone, tone, { ...tone, id: '../x' }, { ...tone, id: 't-9', name: ' ' }, { id: 't-8', name: 'x' }]), [tone]);
  assert.deepEqual(['a-1', 'A', '../x', '', 'x'.repeat(65), 5].map(isToneId), [true, false, false, false, false, false]);
}

// 🎸 엔진 관리인: 가짜 엔진으로 순서와 상태 확인
async function hostTests() {
  const setup = (o: { fail?: () => Error | null; old?: boolean; away?: () => { away: number; heard: number; gap: number; problem: string } | null } = {}) => {
    const log: string[] = [];
    let h: LiveHandlers = {};
    let owned = false;
    let clock = 0;
    const start = async (_: RigSettings, files: RigFiles, monitor: boolean, handlers: LiveHandlers) => {
      const e = o.fail?.();
      if (e) throw e;
      log.push(`start ${files.namA ?? '-'} ${monitor}`);
      h = handlers;
      const live = {
        input: 'mic',
        set: () => {},
        loadNam: async (slot: number, uri?: string) => { log.push(`nam${slot} ${uri ?? '-'}`); return { ok: true }; },
        loadIr: async (uri?: string) => { log.push(`ir ${uri ?? '-'}`); return true; },
        loadAu: async (id: string | null) => { log.push(`au ${id ?? '-'}`); return { ok: true }; },
        showAuView: async () => ({ ok: true }),
        prepareRecording: async (dry: boolean) => { log.push(`prep ${dry ? 'dry' : 'wet'}`); },
        startRecording: () => { log.push('rec'); },
        finishRecording: async (keep: boolean) => { log.push(`fin ${keep}`); return { uri: keep ? 'x.wav' : null, clipped: false, interrupted: false }; },
        pause: async () => { log.push('pause'); },
        resume: async () => { log.push('resume'); },
        stop: async () => { log.push('stop'); },
        ...(o.old ? {} : { tapInput: (cb: (x: Float32Array, sr: number) => void) => {
          log.push('tap');
          cb(new Float32Array(3), 48000);
          return () => { log.push('untap'); };
        } }),
        awayInfo: () => o.away?.() ?? null,
      } as unknown as RigLive;
      return { live, report: {} };
    };
    const host = createRigHost({ start, uri: async (id) => `file:${id}`, nam: true, claim: async (own) => { owned = own; }, wait: async () => {}, now: () => clock });
    return { host, log, take: () => log.splice(0), stale: () => h.onStale?.(), meter: (auIn: number, auOut: number) => h.onMeter?.({ auIn, auOut } as never),
      plug: (peak: number, other: number) => h.onMeter?.({ peak, other } as never),
      later: (min: number, peak: number) => { clock += min * 60_000; h.onMeter?.({ peak } as never); },
      route: (input: string, output: string) => h.onRoute?.({ input: { type: input }, output: { type: output } } as never), owned: () => owned };
  };
  const A = { ...DEFAULT_RIG, on: true, namA: { id: 'a', lite: false } };

  { // 켜기 → 파일 바꾸기 → 녹음해도 엔진은 그대로(소리가 안 끊김) → 끄기
    const x = setup();
    await x.host.set(A);
    assert.deepEqual(x.take(), [], '꺼져 있으면 아무것도 안 함');
    assert.equal(await x.host.turnOn(), 'ok');
    assert.equal(x.host.getState().phase, 'on');
    assert.equal(x.owned(), true);
    assert.deepEqual(x.take(), ['start file:a true'], '켜면 소리가 들림');
    assert.equal(await x.host.turnOn(), 'ok');
    assert.deepEqual(x.take(), [], '두 번 켜도 엔진은 하나');
    await x.host.set({ ...A, levelDb: 3 });
    assert.deepEqual(x.take(), [], '노브만 돌리면 파일을 다시 안 읽음');
    await x.host.set({ ...A, namA: { id: 'b', lite: false }, irId: 'i', au: { ...A.au, id: 'u' } });
    assert.deepEqual(x.take(), ['nam0 file:b', 'ir file:i', 'au u']);
    await x.host.reloadAu();
    assert.deepEqual(x.take(), ['au u'], '같은 이펙트 다시 불러오기');
    await x.host.set(A);
    assert.deepEqual(x.take(), ['nam0 file:a', 'ir -', 'au -']);

    assert.equal(await x.host.ready(), true);
    assert.equal(await x.host.prepareTake(true), 'mic');
    x.host.startTake();
    await x.host.turnOff();
    assert.equal(x.host.getState().phase, 'on', '녹음 중에는 꺼지지 않음');
    assert.equal((await x.host.finishTake(true)).uri, 'x.wav');
    assert.deepEqual(x.take(), ['prep dry', 'rec', 'fin true'], '녹음이 끝나도 엔진은 안 멈춤');
    assert.equal(x.owned(), true);
    await x.host.turnOff();
    assert.deepEqual(x.take(), ['stop']);
    assert.equal(x.host.getState().phase, 'off');
    assert.equal(x.owned(), false);
  }
  { // 잠깐 멈춤: 까닭이 모두 풀려야 다시 남, 멈춘 채로 켜도 소리가 안 남
    const x = setup();
    await x.host.turnOn();
    x.take();
    await Promise.all([x.host.hold('tuner'), x.host.hold('background')]);
    assert.deepEqual(x.take(), ['pause']);
    assert.equal(x.owned(), false, '튜너가 소리 장치를 쓸 수 있음');
    await x.host.release('tuner', 300);
    assert.deepEqual(x.take(), []);
    await x.host.release('background');
    assert.deepEqual(x.take(), ['resume']);
    await x.host.release('tuner', 300);
    assert.deepEqual(x.take(), [], '멈춘 적 없으면 아무 일도 없음');
    await x.host.turnOff();
    x.take();
    await x.host.hold('tuner');
    await x.host.turnOn();
    assert.deepEqual(x.take(), ['start - true', 'pause']);
  }
  { // 소리를 꺼 두고 녹음: 녹음 동안만 켬
    const x = setup();
    await x.host.set({ ...A, monitor: true });
    assert.equal(await x.host.ready(), false);
    await x.host.prepareTake(false);
    x.host.startTake();
    await x.host.finishTake(true);
    assert.deepEqual(x.take(), ['start file:a true', 'prep wet', 'rec', 'fin true', 'stop']);
    assert.equal(x.owned(), false);
    await x.host.prepareTake(true);
    await x.host.finishTake(false);
    assert.deepEqual(x.take(), ['start - false', 'prep dry', 'fin false', 'stop'], '효과 없는 녹음은 내 소리도 안 들려줌');
  }
  { // 장치가 바뀌면 다시 켬. 녹음 중이면 끝난 뒤에
    const x = setup();
    await x.host.turnOn();
    x.take();
    x.stale();
    await x.host.ready();
    assert.deepEqual(x.take(), ['stop', 'start - true']);
    await x.host.prepareTake(false);
    x.stale();
    await x.host.ready();
    assert.deepEqual(x.take(), ['prep wet']);
    await x.host.finishTake(true);
    await x.host.ready();
    assert.deepEqual(x.take(), ['fin true', 'stop', 'start - true']);
  }
  { // 실패: 권한 거절 / 그 밖. 다음에 다시 켤 수 있음
    let e: Error | null = new MicDenied();
    const x = setup({ fail: () => e });
    assert.equal(await x.host.turnOn(), 'denied');
    assert.equal(x.host.getState().phase, 'off');
    assert.equal(x.owned(), false);
    e = new Error('x');
    assert.equal(await x.host.turnOn(), 'error');
    await assert.rejects(x.host.prepareTake(false));
    assert.equal(x.host.taking(), false);
    assert.equal(x.owned(), false);
    e = null;
    assert.equal(await x.host.turnOn(), 'ok');
  }
  { // 다른 앱을 보는 동안: 소리는 그대로. 오래 조용하면 쉬고, 돌아오면 다시 남
    const x = setup();
    await x.host.turnOn();
    x.route('usb', 'usb');
    x.take();
    let drawn = 0;
    x.host.onMeter(() => { drawn++; });
    await x.host.setAway(true);
    x.later(29, 0);
    x.later(5, 0.3); // 다시 연주함 → 처음부터 셈
    x.later(29, 0.001);
    await x.host.ready();
    assert.deepEqual(x.take(), [], '계속 소리가 남');
    assert.equal(drawn, 0, '안 보이는 미터는 안 그림');
    await x.host.setAway(false);
    assert.deepEqual(x.take(), ['resume'], '돌아오면 끊긴 게 없는지 확인');
    x.later(1, 0);
    assert.equal(drawn, 1);
    await x.host.setAway(true);
    x.later(31, 0);
    x.later(1, 0);
    await x.host.ready();
    assert.deepEqual(x.take(), ['pause'], '30분 넘게 조용하면 쉼');
    await x.host.setAway(false);
    assert.deepEqual(x.take(), ['resume']);

    // 하울링 때문에 막혀 있으면 들리지도 않으니 바로 쉼. 녹음 중이면 그대로
    x.route('builtIn', 'builtIn');
    await x.host.setAway(true);
    assert.deepEqual(x.take(), ['pause']);
    await x.host.setAway(false);
    await x.host.prepareTake(false);
    x.take();
    await x.host.setAway(true);
    x.later(60, 0);
    await x.host.ready();
    assert.deepEqual(x.take(), [], '녹음 중에는 쉬지 않음');
    await x.host.finishTake(true);
    await x.host.setAway(false);

    // 꺼져 있을 때 나갔다 와도 아무 일 없음
    await x.host.turnOff();
    x.take();
    await x.host.setAway(true);
    await x.host.setAway(false);
    assert.deepEqual(x.take(), []);
  }
  { // 🎤 튜너가 Rig 소리를 나눠 듣기: Rig는 안 멈춤. 꺼져 있거나 쉬는 중이거나 예전 빌드면 null
    const x = setup();
    const got: number[] = [];
    const cb = (s: Float32Array, sr: number) => { got.push(s.length, sr); };
    assert.equal(await x.host.tap(cb), null);
    const [, off] = await Promise.all([x.host.turnOn(), x.host.tap(cb)]); // 켜는 중이면 다 켜진 뒤에
    off!();
    assert.deepEqual(got, [3, 48000]);
    assert.deepEqual(x.take(), ['start - true', 'tap', 'untap']);
    await x.host.hold('away');
    assert.equal(await x.host.tap(cb), null);
    const y = setup({ old: true });
    await y.host.turnOn();
    assert.equal(await y.host.tap(cb), null);
  }
  { // 다른 앱을 보고 온 동안 소리가 끊겼으면 알려 줌, 다음에 괜찮으면 지움
    let info = { away: 60, heard: 59, gap: 0.1, problem: '' };
    const x = setup({ away: () => info });
    await x.host.turnOn();
    const trip = async () => { await x.host.setAway(true); await x.host.setAway(false); return x.host.getState().cut; };
    assert.equal(await trip(), null);
    info = { away: 60, heard: 5, gap: 55, problem: 'interrupted 1' };
    assert.equal((await trip())?.problem, 'interrupted 1');
    info = { away: 60, heard: 60, gap: 0, problem: '' };
    assert.equal(await trip(), null);
  }
  { // 🎚 톤 바꾸기: 이펙트 앱의 노브 저장 → 되돌리기 → 이펙트 바꾸기 순서. 목표에서 켜면 다 켜진 뒤에 녹음 준비
    const x = setup();
    const B = { ...A, namA: { id: 'b', lite: false }, au: { ...A.au, id: 'v' } };
    await x.host.set({ ...A, au: { ...A.au, id: 'u' } });
    await x.host.turnOn();
    x.take();
    x.host.inLine(async () => { await null; x.log.push('keep u'); });
    x.host.inLine(async () => { await null; x.log.push('use v'); });
    await x.host.set(B);
    assert.deepEqual(x.take(), ['keep u', 'use v', 'nam0 file:b', 'au v']);
    await x.host.turnOff();
    x.take();
    x.host.inLine(async () => { throw new Error('노브 저장 실패'); }).catch(() => {});
    x.host.set(A);
    x.host.turnOn();
    assert.equal(await x.host.ready(), true, '노브 저장이 실패해도 톤은 켜짐');
    await x.host.prepareTake(false);
    assert.deepEqual(x.take(), ['start file:a true', 'prep wet']);
  }
  { // 🎚 악기를 다른 번호에 꽂았을 때: 켜 둔 동안 화면에 알려 주고, 녹음이 끝나면 녹음 결과에도 알려 줌
    const x = setup();
    const quiet = (n = ELSEWHERE_TICKS, other = 2) => { for (let i = 0; i < n; i++) x.plug(0.0005, other); };
    await x.host.set(A);
    await x.host.turnOn();
    quiet();
    assert.equal(x.host.getState().elsewhere, 2);
    quiet(1, -1);
    assert.equal(x.host.getState().elsewhere, 2, '연주를 잠깐 쉬어도 안내는 그대로');
    await x.host.prepareTake(false);
    x.host.startTake();
    quiet();
    assert.equal((await x.host.finishTake(true)).elsewhere, 2);
    await x.host.set({ ...A, channel: 2 });
    assert.equal(x.host.getState().elsewhere, null, '채널을 바꾸면 사라짐');
    await x.host.set(A);
    await x.host.prepareTake(false);
    x.host.startTake();
    quiet();
    x.plug(0.2, -1);
    quiet();
    const r = await x.host.finishTake(true);
    assert.equal('elsewhere' in r, false, '듣는 채널에 연주가 들어왔으면 말하지 않음');
    assert.equal(x.host.getState().elsewhere, null);
    await x.host.turnOff();
    // 소리를 꺼 두고 하는 녹음도
    await x.host.prepareTake(false);
    x.host.startTake();
    quiet();
    assert.equal((await x.host.finishTake(true)).elsewhere, 2);
    assert.equal(x.host.getState().elsewhere, null);
  }
  { // 이펙트 무음 알림
    const x = setup();
    await x.host.set({ ...A, au: { ...A.au, id: 'u' } });
    await x.host.turnOn();
    for (let i = 0; i < AU_SILENT_TICKS; i++) x.meter(0.2, 0);
    assert.equal(x.host.getState().auSilent?.input, 0.2);
    x.meter(0.2, 0.1);
    assert.equal(x.host.getState().auSilent, null);
  }
}
await hostTests();

// ---------- 🔌 USB 직접 연결을 쓸지 처음 한 번만 물어보기
const usb0 = { on: false, present: true, answered: false };
assert.strictEqual(shouldAskUsb(usb0), true, '인터페이스가 꽂혀 있고 답한 적이 없으면 물어봄');
assert.strictEqual(shouldAskUsb({ ...usb0, answered: true }), false, '한 번 답했으면 다시 안 물음 (지금처럼 쓰기도 답)');
assert.strictEqual(shouldAskUsb({ ...usb0, present: false }), false, '꽂힌 것이 없으면 안 물음');
assert.strictEqual(shouldAskUsb({ ...usb0, on: true }), false, '이미 쓰는 중이면 안 물음');
assert.strictEqual(shouldAskUsb({ on: false, present: true }), false, '답을 모르는 예전 빌드면 안 물음');
assert.strictEqual(shouldAskUsb(null), false, '아이폰·웹(직접 연결 없음)에서는 안 물음');

console.log('톤(IR·Rig 엔진) 테스트 통과 ✅');
