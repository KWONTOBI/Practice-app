import assert from 'node:assert';
import { cleanVolume, parseVolume, VOLUME_STEP, volumeGain } from './audio/volume.ts';
import {
  bpmAtOriginal, bpmAtRate, clampRate, EMPTY_LOOP, fmtTime, fmtTimeFine,
  loopJumpTarget, nudgeLoop, setLoopA, setLoopB,
} from './player/practice.ts';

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

console.log('플레이어 테스트 통과 ✅');
