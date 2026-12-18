import { parseGoals } from './goals.ts';
import assert from 'node:assert';
const ok = { id: '1', title: '릭 #3', type: '릭', instrument: '일렉 기타', visibility: '나만', done: true, date: '2026-12-18' };
assert.deepEqual(parseGoals(null), []);
assert.deepEqual(parseGoals('깨진 데이터{'), []);
assert.deepEqual(parseGoals('{"a":1}'), []);
assert.deepEqual(parseGoals(JSON.stringify([ok])), [ok]);
assert.deepEqual(parseGoals(JSON.stringify([{ ...ok, recordingUri: 'file:///a.m4a' }]))[0].recordingUri, 'file:///a.m4a');
assert.deepEqual(parseGoals(JSON.stringify([ok, { id: 2 }, null, 'x'])), [ok]); // 이상한 항목만 버림
assert.equal(parseGoals(JSON.stringify([{ ...ok, done: 'yes' }]))[0].done, false);
console.log('목표 저장 테스트 통과 ✅');
