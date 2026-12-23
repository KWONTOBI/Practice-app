// 연습 기록 계산 테스트. 실행: node src/practice.test.ts
import assert from 'node:assert/strict';
import {
  addDays, addPractice, bestStreak, crownDue, currentStreak, dayKey, DEFAULT_REMINDER, firstRecordingFor, formatDuration, hoursMinutes,
  MAX_SESSION_SEC, monthGrid, previousRecordingFor, monthSummary, parsePracticeLog, parseReminder, parseTimer, pieceKey, practiceDays,
  reminderPlan, sessionSeconds, shiftReminderTime,
} from './practice.ts';
import { parseGoals, type Goal } from './goals.ts';

// 날짜
assert.equal(dayKey(new Date(2026, 0, 5, 1, 30)), '2026-01-05'); // 폰 시간 기준 (새벽이어도 그날)
assert.equal(addDays('2026-03-01', -1), '2026-02-28');
assert.equal(addDays('2024-02-28', 1), '2024-02-29'); // 윤년
assert.equal(addDays('2026-12-31', 1), '2027-01-01');

// 연습 시간 기록
assert.deepEqual(parsePracticeLog(null), {});
assert.deepEqual(parsePracticeLog('{oops'), {});
assert.deepEqual(parsePracticeLog('[1,2]'), {});
assert.deepEqual(parsePracticeLog('{"2026-12-20":90,"bad":5,"2026-12-21":-3,"2026-12-22":"9","2026-12-23":999999}'), { '2026-12-20': 90, '2026-12-23': 86400 });
let log = addPractice({}, '2026-12-20', 60);
log = addPractice(log, '2026-12-20', 30.4);
assert.deepEqual(log, { '2026-12-20': 90 });
assert.equal(addPractice(log, '2026-12-20', 0), log); // 0초는 그대로
assert.equal(addPractice(log, 'nope', 10), log);

// 타이머
assert.equal(sessionSeconds(1000, 61_000), 60);
assert.equal(sessionSeconds(5000, 1000), 0); // 시계가 뒤로 가도 0
assert.equal(sessionSeconds(0, 10 * 3600 * 1000), MAX_SESSION_SEC); // 최대 4시간
assert.deepEqual(parseTimer('{"goalId":"1","startedAt":5}'), { goalId: '1', startedAt: 5 });
assert.equal(parseTimer('{"goalId":1}'), null);
assert.equal(parseTimer('xx'), null);
assert.equal(formatDuration(59), '0:59');
assert.equal(formatDuration(3720), '1:02:00');
assert.deepEqual(hoursMinutes(7500), { h: 2, m: 5 });

// 목표 데이터: 도장 날짜·연습 시간 읽기
const parsed = parseGoals(JSON.stringify([
  { id: '1', title: 'a', type: '곡', instrument: '베이스', visibility: '나만', date: '2026-12-01', done: true, doneAt: '2026-12-02', practiceSec: 125.6 },
  { id: '2', title: 'b', type: '곡', instrument: '베이스', visibility: '나만', date: '2026-12-01', done: false, doneAt: '2026-12-02', practiceSec: -5 },
]));
assert.equal(parsed[0].doneAt, '2026-12-02');
assert.equal(parsed[0].practiceSec, 126);
assert.equal(parsed[1].doneAt, undefined); // 도장 안 받았으면 날짜도 없음
assert.equal(parsed[1].practiceSec, undefined);

// 연습한 날·연속 기록
const g = (o: Partial<Goal>): Goal => ({ id: '1', title: 't', type: '기타', instrument: '베이스', visibility: '나만', done: false, date: '2026-12-01', ...o });
const days = practiceDays(
  [g({ done: true, doneAt: '2026-12-19' }), g({ done: true, date: '2026-12-10' }), g({ done: false, date: '2026-12-05' })],
  { '2026-12-18': 60, '2026-12-17': 30, '2026-12-11': 10, '2026-12-12': 0 },
);
assert.deepEqual([...days].sort(), ['2026-12-10', '2026-12-11', '2026-12-17', '2026-12-18', '2026-12-19']);
assert.equal(currentStreak(days, '2026-12-19'), 3); // 17·18·19
assert.equal(currentStreak(days, '2026-12-20'), 3); // 오늘 아직 안 해도 어제까지 이어짐
assert.equal(currentStreak(days, '2026-12-21'), 0); // 하루 빠지면 끊김
assert.equal(bestStreak(days), 3);
assert.equal(bestStreak(new Set()), 0);

// 달력: 2026년 12월 1일은 화요일
const grid = monthGrid(2026, 11);
assert.deepEqual(grid[0], [null, null, '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05']);
assert.equal(grid.flat().filter(Boolean).length, 31);
assert.ok(grid.every((w) => w.length === 7));
assert.deepEqual(monthSummary(days, { '2026-12-18': 60, '2026-11-30': 99 }, 2026, 11), { sec: 60, days: 5 });

// 처음 vs 지금
const song = (id: string, date: string, extra: Partial<Goal> = {}) =>
  g({ id, date, type: '곡', title: '연습', details: { artist: 'Bill Evans', song: 'Waltz for Debby' }, recordingUri: `file://${id}.m4a`, ...extra });
const first = song('100', '2026-12-01');
const mid = song('200', '2026-12-05', { details: { artist: 'bill  evans', song: 'waltz for debby ' } }); // 대소문자·공백 달라도 같은 곡
const now = song('300', '2026-12-20');
const otherInst = song('050', '2026-11-01', { instrument: '피아노' }); // 다른 악기는 따로
const noRec = song('010', '2026-10-01', { recordingUri: undefined }); // 녹음 없는 건 제외
const all = [now, mid, first, otherInst, noRec];
assert.equal(pieceKey(first), pieceKey(mid));
assert.notEqual(pieceKey(first), pieceKey(otherInst));
assert.equal(firstRecordingFor(all, now)?.id, '100');
assert.equal(firstRecordingFor(all, mid)?.id, '100');
assert.equal(firstRecordingFor(all, first), null); // 가장 처음 것은 비교 대상 없음
assert.equal(firstRecordingFor(all, { ...now, recordingUri: undefined }), null);
const lick1 = g({ id: '1', type: '릭', title: 'Lick A', recordingUri: 'a', date: '2026-12-01' });
const lick2 = g({ id: '2', type: '릭', title: 'Lick B', recordingUri: 'b', date: '2026-12-02' });
assert.equal(firstRecordingFor([lick1, lick2], lick2), null); // 제목이 다른 릭은 다른 것
assert.equal(previousRecordingFor(all, now)?.id, mid.id); // 세 번째 녹음 → 직전은 두 번째
assert.equal(previousRecordingFor(all, mid), null); // 두 번째 녹음 → 직전 = 처음이라 따로 없음
assert.equal(previousRecordingFor(all, first), null);

// 연습 알림
assert.deepEqual(shiftReminderTime({ on: true, hour: 20, minute: 0 }, 1), { on: true, hour: 20, minute: 1 });
assert.deepEqual(shiftReminderTime({ on: true, hour: 20, minute: 59 }, 1), { on: true, hour: 21, minute: 0 }, '분이 넘치면 다음 시');
assert.deepEqual(shiftReminderTime({ on: true, hour: 23, minute: 58 }, 5), { on: true, hour: 0, minute: 3 }, '자정 넘기기');
assert.deepEqual(shiftReminderTime({ on: true, hour: 0, minute: 0 }, -60), { on: true, hour: 23, minute: 0 }, '자정 거꾸로');
assert.deepEqual(reminderPlan({ on: true, hour: 6, minute: 47 }, new Date(2026, 11, 20, 5), false, 0)[0].at, new Date(2026, 11, 20, 6, 47), '분까지 정확히');
assert.deepEqual(parseReminder(null), DEFAULT_REMINDER);
assert.deepEqual(parseReminder('{"on":true,"hour":7,"minute":30}'), { on: true, hour: 7, minute: 30 });
assert.deepEqual(parseReminder('{"on":true,"hour":24,"minute":0}'), DEFAULT_REMINDER);
assert.deepEqual(reminderPlan({ on: false, hour: 20, minute: 0 }, new Date(2026, 11, 20, 9), false, 0), []);
const rem = { on: true, hour: 20, minute: 0 };
const morning = reminderPlan(rem, new Date(2026, 11, 20, 9, 0), false, 2);
assert.equal(morning.length, 7);
assert.equal(morning[0].kind, 'open'); // 오늘 선언한 목표 2개가 남음
assert.equal(morning[0].at.getDate(), 20);
assert.equal(morning[0].at.getHours(), 20);
assert.ok(morning.slice(1).every((r) => r.kind === 'daily'));
assert.equal(reminderPlan(rem, new Date(2026, 11, 20, 9), true, 2)[0].at.getDate(), 21); // 오늘 연습했으면 오늘은 건너뜀
assert.equal(reminderPlan(rem, new Date(2026, 11, 20, 21), false, 0)[0].at.getDate(), 21); // 이미 지난 시간도 건너뜀
assert.equal(reminderPlan(rem, new Date(2026, 11, 30, 9), false, 0)[2].at.getMonth(), 0); // 해 넘어가기 (1월 1일)

// 왕관 비둘기: 연속 7·30·100일(그 뒤 100일마다)에 한 번씩
{
  const T = '2026-12-23';
  const run = (n: number) => new Set(Array.from({ length: n }, (_, i) => addDays(T, -i))); // 오늘까지 n일
  assert.equal(crownDue(new Set([...run(7)].slice(1)), T), true, '오늘 도장으로 7일째');
  assert.equal(crownDue(run(6), T), false);
  assert.equal(crownDue(run(7), T, T), false, '오늘 이미 받음');
  assert.equal(crownDue(run(9), T, addDays(T, -2)), false, '7일째에 받았으면 30일까지 기다림');
  assert.equal(crownDue(run(9), T), true, '7일째에 도장을 안 찍었으면 다음 도장 때');
  assert.equal(crownDue(run(30), T, addDays(T, -23)), true);
  assert.equal(crownDue(run(100), T, addDays(T, -70)), true);
  assert.equal(crownDue(run(150), T, addDays(T, -50)), false);
  assert.equal(crownDue(run(200), T, addDays(T, -100)), true);
  assert.equal(crownDue(run(7), T, addDays(T, -40)), true, '끊겼다가 다시 7일');
}

console.log('연습 기록 테스트 통과 ✅');
