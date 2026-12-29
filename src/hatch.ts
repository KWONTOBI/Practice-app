// 🥚 새 알: 연습한 날 30일마다 알이 하나 생기고, 10일 더 연습하면 동물이 태어남. 테스트: node src/goals.test.ts
// - 도장에서 만난 동물만 태어남 (도장이 먼저, 알은 나중). 이미 태어난 동물은 다시 안 나옴
// - 그 10일 동안 연습을 많이 할수록 귀한 동물이 나올 가능성이 커짐. 하루에 세는 양에는 끝이 있어서 무리할 필요 없음
// - 쉬어도 알은 깨지거나 사라지지 않고 그대로 기다림
import { msg } from './i18n/fill.ts';
import type { PracticeLog } from './practice.ts';
import { isDayKey } from './practice.ts';
import type { HiddenStamp, StampBook } from './stamps.ts';

export const EGG_EVERY = 30; // 첫 번째 알은 30일째, 두 번째는 60일째…
export const HATCH_DAYS = 10;
/** 하루에 세는 힘: 연습한 날 1 + 10분마다 1 (30분까지) + 녹음마다 1 (2개까지) = 6 */
export const MAX_MIN = 30, MAX_RECS = 2;
const DAY_MAX = 1 + MAX_MIN / 10 + MAX_RECS;

/** 귀한 정도: 0 친근한, 1 멋진, 2 귀한, 3 전설 */
export const TIERS = ['🌱', '⭐', '💎', '🔥'] as const;
/** 알에서 태어나는 동물. id = 도장 이름(stamps.ts). hello: 태어나서 하는 첫인사 */
export const ANIMALS = [
  { id: 'penguin', tier: 0, hello: msg('얼음 위에서도 박자는 안 미끄러져요!') },
  { id: 'hoot', tier: 0, hello: msg('부엉부엉! 밤에도 피아노는 살살 칠게요!') },
  { id: 'pelican', tier: 0, hello: msg('부리에 숨을 가득 모아서 빰빠밤!') },
  { id: 'raptor', tier: 1, hello: msg('하늘 높이 솟는 솔로, 들어 볼래요?') },
  { id: 'ostrich', tier: 1, hello: msg('쿵쿵 짝! 다리가 길어서 박자도 시원시원해요!') },
  { id: 'dodo', tier: 2, hello: msg('다들 사라진 줄 알았죠? 기타 치고 있었어요!') },
  { id: 'monster', tier: 2, hello: msg('크앙! 베이스는 낮을수록 신나요!') },
  { id: 'cerberus', tier: 3, hello: msg('머리가 셋이라 화음은 혼자서도 돼요!') },
  { id: 'centaur', tier: 3, hello: msg('따각따각! 발굽으로 박자도 맞춰요!') },
  { id: 'phoenix', tier: 3, hello: msg('틀려도 괜찮아요. 몇 번이든 다시 시작해요!') },
] as const satisfies readonly { id: HiddenStamp; tier: 0 | 1 | 2 | 3; hello: string }[];
export type AnimalId = (typeof ANIMALS)[number]['id'];
export type Hatched = { id: AnimalId; day: string }; // day: 태어난 날
export const isAnimal = (v: unknown): v is AnimalId => ANIMALS.some((x) => x.id === v);
export const animalOf = (id: AnimalId) => ANIMALS.find((x) => x.id === id)!;
/** 축하 공연에서 서는 자리 (뒷줄 → 앞줄). 10마리가 한 번씩 나옴 */
export const STAGE: readonly (readonly AnimalId[])[] = [
  ['hoot', 'ostrich', 'pelican'], ['centaur', 'penguin', 'phoenix', 'dodo'], ['raptor', 'cerberus', 'monster'],
];

/** 알을 데운 정도(0~1). days: 알이 온 뒤의 연습한 날들 (10일까지만 셈) */
export function warmthOf(days: readonly string[], log: PracticeLog, goals: readonly { date: string; doneAt?: string; recordingUri?: string }[]): number {
  let sum = 0;
  for (const day of days.slice(0, HATCH_DAYS)) {
    const recs = goals.filter((g) => g.recordingUri && (g.doneAt ?? g.date) === day).length;
    sum += 1 + Math.floor(Math.min(MAX_MIN, (log[day] ?? 0) / 60) / 10) + Math.min(MAX_RECS, recs);
  }
  return sum / (DAY_MAX * HATCH_DAYS);
}

/**
 * 지금 알의 모습.
 * none: 다음 알까지 left일 / warm: 깨어날 때까지 left일 (fresh = 오늘 막 온 알) / ready: 두드리면 깨어남
 * wait: 다 데워졌는데 아직 도장에서 새 동물을 못 만남 / all: 모두 태어남
 * since: 알이 온 뒤의 연습한 날들 (warmthOf에 넣는 값)
 */
export type Egg = { state: 'none' | 'warm' | 'ready' | 'wait' | 'all'; left: number; fresh: boolean; since: readonly string[] };
export function eggOf(hatched: readonly Hatched[], days: readonly string[], book: StampBook): Egg {
  const start = EGG_EVERY * (hatched.length + 1), had = days.length - start;
  const egg = (state: Egg['state'], left = 0): Egg => ({ state, left, fresh: state === 'warm' && had === 0, since: had > 0 && state !== 'all' ? days.slice(start, start + HATCH_DAYS) : [] });
  if (ANIMALS.every((a) => hatched.some((h) => h.id === a.id))) return egg('all');
  if (had < 0) return egg('none', -had);
  if (had < HATCH_DAYS) return egg('warm', HATCH_DAYS - had);
  return egg(canHatch(hatched, book).length ? 'ready' : 'wait');
}

/** 이번 알에서 나올 수 있는 동물: 도장에서 만났고 아직 안 태어난 동물 */
const canHatch = (hatched: readonly Hatched[], book: StampBook) => ANIMALS.filter((a) => !!book[a.id] && !hatched.some((h) => h.id === a.id));

// 귀한 정도마다 나올 가능성 (친근한·멋진·귀한·전설). 연습량에 따라 COLD에서 HOT 쪽으로 옮겨 감
const COLD = [78, 18, 3, 1], HOT = [25, 35, 25, 15];
export const tierWeights = (warmth: number) => COLD.map((c, i) => c + (HOT[i] - c) * Math.min(1, Math.max(0, warmth)));

/** 태어날 동물 고르기. dice: 0 이상 1 미만의 무작위 수 2개 [귀한 정도, 그중 누구]. 만난 동물이 없는 등급은 빼고 뽑음 */
export function pickAnimal(dice: readonly [number, number], warmth: number, hatched: readonly Hatched[], book: StampBook): AnimalId | null {
  const can = canHatch(hatched, book);
  if (!can.length) return null;
  const w = tierWeights(warmth).map((x, tier) => (can.some((a) => a.tier === tier) ? x : 0));
  let at = dice[0] * w.reduce((a, b) => a + b, 0);
  let tier = w.findIndex((x) => (at -= x) < 0);
  if (tier < 0) tier = can[can.length - 1].tier;
  const group = can.filter((a) => a.tier === tier);
  return group[Math.floor(dice[1] * group.length)].id;
}
export const rollAnimal = (warmth: number, hatched: readonly Hatched[], book: StampBook) => pickAnimal([Math.random(), Math.random()], warmth, hatched, book);

/** 저장된 값 읽기: 모르는 동물·같은 동물 두 번은 버림 */
export function toHatched(v: unknown): Hatched[] {
  const out: Hatched[] = [];
  for (const x of Array.isArray(v) ? v as (Partial<Hatched> | null)[] : []) {
    if (x && isAnimal(x.id) && isDayKey(x.day) && !out.some((h) => h.id === x.id)) out.push({ id: x.id, day: x.day });
  }
  return out;
}
/** 백업 합치기: 두 쪽에서 태어난 동물을 모두 남김 (같은 동물이면 먼저 태어난 날) */
export function mergeHatched(a: readonly Hatched[], b: readonly Hatched[]): Hatched[] {
  const days = new Map<AnimalId, string>();
  for (const { id, day } of [...a, ...b]) { const old = days.get(id); days.set(id, old && old < day ? old : day); }
  return [...days].map(([id, day]) => ({ id, day })).sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0));
}
