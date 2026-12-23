// 숨은 도장: 도장을 처음 찍을 때 가끔 비둘기 대신 다른 그림이 나옴. 테스트: node src/goals.test.ts
// 뽑은 도장은 목표에 저장해서, 도장을 지웠다 다시 찍어도 바뀌지 않음 (다시 뽑기 방지)
import { msg } from './i18n/fill.ts';

/** 언제든 나올 수 있는 도장. odds번에 1번 */
export const RARE_STAMPS = [
  { kind: 'rocker', odds: 30 }, // 곱슬머리 록스타 비둘기 (실제 음악가의 이름·얼굴은 쓰지 않음)
  { kind: 'monster', odds: 50 }, // 직접 그린 괴수 (고지라는 상표·저작권이 있어 쓰지 않음)
  { kind: 'badger', odds: 80 },
  { kind: 'golden', odds: 300 },
] as const;
export const OWL_ODDS = 5; // 밤 11시~새벽 4시에만, 5번에 1번

/** 도감에 보이는 순서와 이름 */
export const HIDDEN_STAMPS = [
  { kind: 'rocker', name: msg('록스타 비둘기') },
  { kind: 'monster', name: msg('괴수') },
  { kind: 'badger', name: msg('벌꿀오소리') },
  { kind: 'golden', name: msg('황금 비둘기') },
  { kind: 'crown', name: msg('왕관 비둘기') },
  { kind: 'owl', name: msg('올빼미') },
  { kind: 'santa', name: msg('산타 비둘기') },
  { kind: 'newyear', name: msg('새해 비둘기') },
] as const;
export type HiddenStamp = (typeof HIDDEN_STAMPS)[number]['kind'];
export type StampKind = 'dove' | HiddenStamp;

export const isHiddenStamp = (v: unknown): v is HiddenStamp => HIDDEN_STAMPS.some((s) => s.kind === v);
export const isStampKind = (v: unknown): v is StampKind => v === 'dove' || isHiddenStamp(v);
export const stampName = (kind: HiddenStamp) => HIDDEN_STAMPS.find((s) => s.kind === kind)!.name;

/**
 * 도장 고르기: 연속 기록 왕관 → 희귀 도장 → 기념일 → 밤 올빼미 → 비둘기.
 * r, owl: 0 이상 1 미만의 무작위 수. crown: 연속 기록 왕관을 받을 차례인가 (practice.ts crownDue)
 */
export function pickStamp(r: number, owl: number, now: Date, crown: boolean): StampKind {
  if (crown) return 'crown';
  let from = 0;
  for (const { kind, odds } of RARE_STAMPS) {
    from += 1 / odds;
    if (r < from) return kind;
  }
  const day = `${now.getMonth() + 1}/${now.getDate()}`;
  if (day === '1/1') return 'newyear';
  if (day === '12/25') return 'santa';
  if ((now.getHours() >= 23 || now.getHours() < 4) && owl < 1 / OWL_ODDS) return 'owl';
  return 'dove';
}

/** 도장을 처음 찍는 순간 한 번 뽑기 */
export const rollStamp = (now: Date, crown: boolean) => pickStamp(Math.random(), Math.random(), now, crown);

// ── 비밀 도감: 찾은 도장 기록 (목표를 지워도 남음) ──
export const STAMP_BOOK_KEY = 'practice-app/stamp-book/v1';
export type StampBook = Partial<Record<HiddenStamp, { first: string; last: string; n: number }>>; // 처음·마지막 받은 날, 받은 횟수

export function addToBook(book: StampBook, kind: HiddenStamp, day: string): StampBook {
  const old = book[kind];
  return { ...book, [kind]: { first: old?.first ?? day, last: day, n: (old?.n ?? 0) + 1 } };
}

/** 목표에는 있는데 도감에 없는 도장 채우기 (도감이 생기기 전에 찍은 도장) */
export function fillBook(book: StampBook, goals: { stamp?: StampKind; doneAt?: string; date: string }[]): StampBook {
  let out = book;
  for (const g of goals) if (isHiddenStamp(g.stamp) && !book[g.stamp]) out = addToBook(out, g.stamp, g.doneAt ?? g.date);
  return out;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
export function parseStampBook(raw: string | null): StampBook {
  try {
    const data = JSON.parse(raw ?? '{}') as Record<string, { first?: unknown; last?: unknown; n?: unknown } | null> | null;
    const out: StampBook = {};
    for (const { kind } of HIDDEN_STAMPS) {
      const e = data?.[kind];
      if (typeof e?.first !== 'string' || !DAY.test(e.first)) continue;
      out[kind] = {
        first: e.first,
        last: typeof e.last === 'string' && DAY.test(e.last) ? e.last : e.first,
        n: typeof e.n === 'number' && Number.isInteger(e.n) && e.n > 0 ? e.n : 1,
      };
    }
    return out;
  } catch {
    return {};
  }
}
