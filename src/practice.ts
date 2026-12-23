// 연습 기록 계산 (화면과 상관없는 순수 계산이라 node로 바로 테스트함: src/practice.test.ts)
// - 날짜: 폰 시간대 기준 'YYYY-MM-DD'
// - 연습 시간 기록: 날짜별로 몇 초 연습했는지 (목표를 지워도 기록은 남음)
// - 연속 기록(🔥)·달력: 연습 시간이 있거나 도장 받은 날 = 연습한 날
// - 처음 vs 지금: 같은 곡(같은 연습 거리)의 가장 처음 녹음 찾기
// - 연습 알림: 앞으로 며칠 동안 언제 알림을 보낼지
import type { Goal } from './goals.ts';

export const PRACTICE_LOG_KEY = 'practice-app/practice-log/v1';
export const TIMER_KEY = 'practice-app/timer/v1';
export const REMINDER_KEY = 'practice-app/reminder/v1';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export const isDayKey = (v: unknown): v is string => typeof v === 'string' && DAY_RE.test(v);
const pad = (n: number) => String(n).padStart(2, '0');

/** 폰 시간대 기준 날짜 글자 'YYYY-MM-DD' (toISOString은 세계 표준시라 한국 아침 9시 전엔 어제 날짜가 됨) */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'YYYY-MM-DD'에서 n일 더하거나 뺀 날짜 */
export function addDays(key: string, n: number): string {
  const [y, m, d] = key.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`;
}

// ── 연습 시간 기록 ─────────────────────────────
export type PracticeLog = Record<string, number>; // 날짜 → 연습한 초
const DAY_SEC = 24 * 3600;

export function parsePracticeLog(raw: string | null): PracticeLog {
  if (!raw) return {};
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return {};
    const out: PracticeLog = {};
    for (const [k, v] of Object.entries(data as Record<string, unknown>)) {
      if (isDayKey(k) && typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.min(DAY_SEC, Math.round(v));
    }
    return out;
  } catch {
    return {};
  }
}

export function addPractice(log: PracticeLog, day: string, sec: number): PracticeLog {
  if (!isDayKey(day) || !(sec > 0)) return log;
  return { ...log, [day]: Math.min(DAY_SEC, (log[day] ?? 0) + Math.round(sec)) };
}

// ── 연습 타이머 ─────────────────────────────
/** 한 번에 최대 4시간까지만 기록 (타이머 끄는 걸 잊어도 기록이 터무니없이 커지지 않게) */
export const MAX_SESSION_SEC = 4 * 3600;
export type RunningTimer = { goalId: string; startedAt: number }; // startedAt: Date.now() 값

export function sessionSeconds(startedAt: number, now: number): number {
  return Math.max(0, Math.min(MAX_SESSION_SEC, Math.floor((now - startedAt) / 1000)));
}

export function parseTimer(raw: string | null): RunningTimer | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    if (typeof d?.goalId === 'string' && typeof d.startedAt === 'number' && Number.isFinite(d.startedAt)) {
      return { goalId: d.goalId, startedAt: d.startedAt };
    }
  } catch {
    // 깨진 값은 무시
  }
  return null;
}

/** 시간 표시: 59초 → '0:59', 1시간 2분 → '1:02:00' */
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h > 0 ? `${h}:${pad(m)}:${pad(r)}` : `${m}:${pad(r)}`;
}

/** 분 단위로 대충 (연습 기록 요약용): 0분, 45분, 2시간 5분 → { h, m } */
export function hoursMinutes(sec: number): { h: number; m: number } {
  const total = Math.floor(Math.max(0, sec) / 60);
  return { h: Math.floor(total / 60), m: total % 60 };
}

// ── 연습한 날·연속 기록 ─────────────────────────────
/** 연습한 날 = 연습 시간 기록이 있거나, 그날 도장을 받은 날 */
export function practiceDays(goals: Goal[], log: PracticeLog): Set<string> {
  const days = new Set(Object.keys(log).filter((k) => log[k] > 0));
  for (const g of goals) if (g.done) days.add(g.doneAt ?? g.date);
  return days;
}

/** 지금 이어지고 있는 연속 기록. 오늘 아직 안 했어도 어제까지 이어졌으면 살아 있음 */
export function currentStreak(days: Set<string>, today: string): number {
  let day = days.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (days.has(day)) { n++; day = addDays(day, -1); }
  return n;
}

export function bestStreak(days: Set<string>): number {
  let best = 0;
  for (const d of days) {
    if (days.has(addDays(d, -1))) continue; // 연속 구간의 첫날에서만 세기
    let n = 0, cur = d;
    while (days.has(cur)) { n++; cur = addDays(cur, 1); }
    best = Math.max(best, n);
  }
  return best;
}

/**
 * 연속 7일·30일·100일(그 뒤로는 100일마다)을 채우고 처음 찍는 도장이면 왕관 비둘기 (숨은 도장, src/stamps.ts).
 * 오늘 도장을 찍는다고 보고 셈. lastCrown: 마지막으로 왕관을 받은 날
 */
export function crownDue(days: Set<string>, today: string, lastCrown?: string): boolean {
  const streak = currentStreak(new Set(days).add(today), today);
  const goal = streak >= 100 ? Math.floor(streak / 100) * 100 : streak >= 30 ? 30 : streak >= 7 ? 7 : 0;
  return goal > 0 && (!lastCrown || lastCrown < addDays(today, goal - streak));
}

/** 달력 한 달: 일요일부터 시작하는 주 단위 칸. 빈칸은 null */
export function monthGrid(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month, 1)).getUTCDay();
  const count = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array(first).fill(null);
  for (let d = 1; d <= count; d++) cells.push(`${year}-${pad(month + 1)}-${pad(d)}`);
  while (cells.length % 7) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** 한 달 동안의 연습 시간(초)과 연습한 날 수 */
export function monthSummary(days: Set<string>, log: PracticeLog, year: number, month: number): { sec: number; days: number } {
  const prefix = `${year}-${pad(month + 1)}-`;
  let sec = 0;
  for (const [k, v] of Object.entries(log)) if (k.startsWith(prefix)) sec += v;
  return { sec, days: [...days].filter((d) => d.startsWith(prefix)).length };
}

// ── 처음 vs 지금 ─────────────────────────────
const norm = (s?: string) => (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

/** 같은 악기로 같은 것을 연습했는지 알아보는 열쇠 (곡이면 아티스트+곡, 교재면 교재+페이지 …) */
export function pieceKey(g: Goal): string {
  const d = g.details ?? {};
  let what: string;
  if (g.type === '곡' && d.song) what = `song|${norm(d.artist)}|${norm(d.song)}`;
  else if (g.type === '앨범' && d.album) what = `album|${norm(d.artist)}|${norm(d.album)}`;
  else if (g.type === '교재' && d.book) what = `book|${norm(d.book)}|${norm(d.bookPart)}`;
  else what = `${g.type}|${norm(g.title)}|${norm(d.book)}|${norm(d.song)}`; // 릭·기타는 제목까지 같아야 같은 것
  return `${norm(g.instrument)}|${what}`;
}

const order = (g: Goal) => `${g.date}|${g.id.padStart(16, '0')}`;

/** 이 목표보다 먼저 녹음한 같은 연습 거리 중 가장 처음 것 (없으면 null) */
export function firstRecordingFor(goals: Goal[], goal: Goal): Goal | null {
  if (!goal.recordingUri) return null;
  const key = pieceKey(goal);
  const earlier = goals
    .filter((g) => g.id !== goal.id && g.recordingUri && order(g) < order(goal) && pieceKey(g) === key)
    .sort((a, b) => (order(a) < order(b) ? -1 : 1));
  return earlier[0] ?? null;
}

/** 이 목표 바로 전에 녹음한 같은 연습 거리 (직전 연습). 처음 녹음과 같으면 null (따로 보여 줄 필요 없음) */
export function previousRecordingFor(goals: Goal[], goal: Goal): Goal | null {
  const first = firstRecordingFor(goals, goal);
  if (!first) return null;
  const key = pieceKey(goal);
  const before = goals.filter((g) => g.id !== goal.id && g.recordingUri && order(g) < order(goal) && pieceKey(g) === key);
  const prev = before.reduce((a, b) => (order(b) > order(a) ? b : a));
  return prev.id === first.id ? null : prev;
}

// ── 연습 알림 ─────────────────────────────
export type Reminder = { on: boolean; hour: number; minute: number };
export const DEFAULT_REMINDER: Reminder = { on: false, hour: 20, minute: 0 };

export function parseReminder(raw: string | null): Reminder {
  if (!raw) return DEFAULT_REMINDER;
  try {
    const d = JSON.parse(raw) as Record<string, unknown>;
    const ok = (v: unknown, max: number): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= max;
    if (typeof d?.on === 'boolean' && ok(d.hour, 23) && ok(d.minute, 59)) return { on: d.on, hour: d.hour, minute: d.minute };
  } catch {
    // 깨진 값은 기본값
  }
  return DEFAULT_REMINDER;
}

/** 알림 시각을 몇 분 당기거나 미루기 (하루를 한 바퀴로: 23:59 + 1분 = 00:00) */
export function shiftReminderTime(rem: Reminder, minutes: number): Reminder {
  const total = (((rem.hour * 60 + rem.minute + Math.round(minutes)) % 1440) + 1440) % 1440;
  return { ...rem, hour: Math.floor(total / 60), minute: total % 60 };
}

export type PlannedReminder = { at: Date; kind: 'open' | 'daily' }; // open: 오늘 선언한 목표가 남음, daily: 매일 응원
/** 앞으로 days일 동안 보낼 알림. 오늘 이미 연습했으면 오늘 알림은 건너뜀 */
export function reminderPlan(rem: Reminder, now: Date, practicedToday: boolean, openToday: number, days = 7): PlannedReminder[] {
  if (!rem.on) return [];
  const out: PlannedReminder[] = [];
  for (let i = 0; i < days; i++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, rem.hour, rem.minute, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    if (i === 0 && practicedToday) continue;
    out.push({ at, kind: i === 0 && openToday > 0 ? 'open' : 'daily' });
  }
  return out;
}
