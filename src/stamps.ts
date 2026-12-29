// 숨은 도장: 도장을 처음 찍을 때 가끔 비둘기 대신 다른 그림이 나옴. 테스트: node src/goals.test.ts
// 뽑은 도장은 목표에 저장해서, 도장을 지웠다 다시 찍어도 바뀌지 않음 (다시 뽑기 방지)
import { msg } from './i18n/fill.ts';
import type { Msg } from './i18n/messages.ts';
import { addDays, dayKey, isDayKey } from './practice.ts';

/** 언제든 나올 수 있는 도장. odds번에 1번 */
export const RARE_STAMPS = [
  { kind: 'rocker', odds: 30 }, // 곱슬머리 록스타 비둘기 (실제 음악가의 이름·얼굴은 쓰지 않음)
  { kind: 'monster', odds: 50 }, // 직접 그린 괴수 (고지라는 상표·저작권이 있어 쓰지 않음)
  { kind: 'badger', odds: 80 },
  { kind: 'golden', odds: 300 },
] as const;
export const OWL_ODDS = 5; // 밤 11시~새벽 4시에만, 5번에 1번
export const BAND_ODDS = 6; // 목표의 악기를 연주하는 비둘기, 6번에 1번
/** 🥚 알에서 태어나는 동물(hatch.ts). 도장에서 먼저 만나야 알에서도 나옴. odds번에 1번 */
export const ANIMAL_STAMPS = [
  { kind: 'penguin', odds: 25 },
  { kind: 'hoot', odds: 25 },
  { kind: 'pelican', odds: 25 },
  { kind: 'raptor', odds: 60 },
  { kind: 'ostrich', odds: 60 },
  { kind: 'dodo', odds: 120 },
  { kind: 'cerberus', odds: 300 },
  { kind: 'centaur', odds: 300 },
  { kind: 'phoenix', odds: 300 },
] as const; // 괴수도 알에서 태어나지만 확률은 위의 RARE_STAMPS (1/50)
export const CHAMP_EVERY = 50; // 도장 50개마다 왕관 동물 (점점 강해짐)

/** 비밀 도감 묶음과 이름 (보이는 순서대로) */
export const STAMP_SECTIONS = [
  { id: 'lucky', title: msg('뜻밖의 도장'), stamps: [
    { kind: 'rocker', name: msg('록스타 비둘기') },
    { kind: 'badger', name: msg('벌꿀오소리') },
    { kind: 'golden', name: msg('황금 비둘기') },
    { kind: 'owl', name: msg('올빼미') },
  ] },
  { id: 'band', title: msg('악기 비둘기'), stamps: [
    { kind: 'bass', name: msg('베이스 치는 비둘기') },
    { kind: 'acoustic', name: msg('어쿠스틱 기타 비둘기') },
    { kind: 'electric', name: msg('일렉트릭 기타 비둘기') },
    { kind: 'drums', name: msg('드럼 치는 비둘기') },
    { kind: 'piano', name: msg('피아노 치는 비둘기') },
    { kind: 'vocal', name: msg('노래하는 비둘기') },
    { kind: 'violin', name: msg('바이올린 켜는 비둘기') },
    { kind: 'wind', name: msg('나팔 부는 비둘기') },
  ] },
  { id: 'season', title: msg('특별한 날'), stamps: [
    { kind: 'newyear', name: msg('새해 비둘기') },
    { kind: 'seollal', name: msg('설날 비둘기') },
    { kind: 'chuseok', name: msg('추석 비둘기') },
    { kind: 'halloween', name: msg('핼러윈 유령 비둘기') },
    { kind: 'santa', name: msg('산타 비둘기') },
  ] },
  { id: 'champ', title: msg('왕관 동물'), stamps: [
    { kind: 'crown', name: msg('왕관 비둘기') },
    { kind: 'eagle', name: msg('왕관 독수리') },
    { kind: 'wolf', name: msg('왕관 늑대') },
    { kind: 'bear', name: msg('왕관 곰') },
    { kind: 'tiger', name: msg('왕관 호랑이') },
    { kind: 'lion', name: msg('왕관 사자') },
    { kind: 'elephant', name: msg('왕관 코끼리') },
    { kind: 'dragon', name: msg('왕관 용') },
  ] },
  { id: 'egg', title: msg('알에서 태어나는 동물'), stamps: [
    { kind: 'penguin', name: msg('바이올린 켜는 펭귄') },
    { kind: 'hoot', name: msg('피아노 치는 부엉이') },
    { kind: 'pelican', name: msg('트럼펫 부는 펠리컨') },
    { kind: 'raptor', name: msg('일렉 기타 치는 독수리') },
    { kind: 'ostrich', name: msg('드럼 치는 타조') },
    { kind: 'dodo', name: msg('통기타 치는 도도새') },
    { kind: 'monster', name: msg('괴수') },
    { kind: 'cerberus', name: msg('노래하는 케르베로스') },
    { kind: 'centaur', name: msg('하프 켜는 켄타우로스') },
    { kind: 'phoenix', name: msg('플루트 부는 불사조') },
  ] },
] as const;
export type StampSection = (typeof STAMP_SECTIONS)[number];
export type HiddenStamp = StampSection['stamps'][number]['kind'];
export type StampKind = 'dove' | HiddenStamp;
export const HIDDEN_STAMPS: readonly { kind: HiddenStamp; name: Msg }[] = STAMP_SECTIONS.flatMap((x) => [...x.stamps]);
/** 50개, 100개, 150개… 순서 */
export const CHAMPS: readonly HiddenStamp[] = STAMP_SECTIONS[3].stamps.map((x) => x.kind);

const BAND: Record<string, HiddenStamp> = {
  '베이스 기타': 'bass', '어쿠스틱 기타': 'acoustic', '일렉트릭 기타': 'electric', '드럼': 'drums',
  '피아노': 'piano', '보컬': 'vocal', '바이올린': 'violin', '관악기': 'wind',
};

export const isHiddenStamp = (v: unknown): v is HiddenStamp => HIDDEN_STAMPS.some((x) => x.kind === v);
export const isStampKind = (v: unknown): v is StampKind => v === 'dove' || isHiddenStamp(v);
export const stampName = (kind: HiddenStamp) => HIDDEN_STAMPS.find((x) => x.kind === kind)!.name;
export const sectionOf = (kind: HiddenStamp): StampSection => STAMP_SECTIONS.find((x) => x.stamps.some((y) => y.kind === kind))!;

// 음력 명절은 해마다 날짜가 달라서 표로 둠 (한국 날짜, 2050년까지. 테스트가 달력 계산과 맞는지 확인)
export const SEOLLAL = ('2026-02-17 2027-02-07 2028-01-27 2029-02-13 2030-02-03 2031-01-23 2032-02-11 2033-01-31 2034-02-19 2035-02-08 2036-01-28 2037-02-15 2038-02-04 '
  + '2039-01-24 2040-02-12 2041-02-01 2042-01-22 2043-02-10 2044-01-30 2045-02-17 2046-02-06 2047-01-26 2048-02-14 2049-02-02 2050-01-23').split(' ');
export const CHUSEOK = ('2026-09-25 2027-09-15 2028-10-03 2029-09-22 2030-09-12 2031-10-01 2032-09-19 2033-09-08 2034-09-27 2035-09-16 2036-10-04 2037-09-24 2038-09-13 '
  + '2039-10-02 2040-09-21 2041-09-10 2042-09-28 2043-09-17 2044-10-05 2045-09-25 2046-09-15 2047-10-04 2048-09-22 2049-09-11 2050-09-30').split(' ');

/** 특별한 날의 도장. 설날·추석은 연휴 3일(전날·당일·다음 날) */
export function seasonStamp(day: string): HiddenStamp | null {
  const md = day.slice(5);
  if (md === '01-01') return 'newyear';
  if (md === '10-31') return 'halloween';
  if (md === '12-25') return 'santa';
  const near = [addDays(day, -1), day, addDays(day, 1)];
  if (near.some((d) => SEOLLAL.includes(d))) return 'seollal';
  if (near.some((d) => CHUSEOK.includes(d))) return 'chuseok';
  return null;
}

/** 저마다 odds번에 1번 나오는 것 중에서 하나 (안 나오면 null) */
function pickOdds(dice: number, list: readonly { kind: HiddenStamp; odds: number }[]): HiddenStamp | null {
  let from = 0;
  for (const { kind, odds } of list) {
    from += 1 / odds;
    if (dice < from) return kind;
  }
  return null;
}

/**
 * 도장 고르기: 왕관 동물 → 뜻밖의 도장 → 특별한 날 → 밤 올빼미 → 알에서 태어나는 동물 → 악기 비둘기 → 비둘기.
 * dice: 0 이상 1 미만의 무작위 수 4개 [뜻밖, 올빼미, 악기, 동물]. champ: 왕관 동물을 받을 차례면 그 동물 (champDue)
 */
export function pickStamp(dice: readonly [number, number, number, number], now: Date, instrument: string, champ: HiddenStamp | null): StampKind {
  if (champ) return champ;
  const lucky = pickOdds(dice[0], RARE_STAMPS);
  if (lucky) return lucky;
  const season = seasonStamp(dayKey(now));
  if (season) return season;
  if ((now.getHours() >= 23 || now.getHours() < 4) && dice[1] < 1 / OWL_ODDS) return 'owl';
  const animal = pickOdds(dice[3], ANIMAL_STAMPS);
  if (animal) return animal;
  if (Object.hasOwn(BAND, instrument) && dice[2] < 1 / BAND_ODDS) return BAND[instrument];
  return 'dove';
}

/** 도장을 처음 찍는 순간 한 번 뽑기 */
export const rollStamp = (now: Date, instrument: string, champ: HiddenStamp | null) =>
  pickStamp([Math.random(), Math.random(), Math.random(), Math.random()], now, instrument, champ);

// ── 도장 잉크 색 ──
/** 설정에서 고를 수 있는 색 */
export const INKS = [
  { id: 'red', color: '#E4572E', name: msg('빨강') },
  { id: 'blue', color: '#2F6FDB', name: msg('파랑') },
  { id: 'green', color: '#2E9E4F', name: msg('초록') },
  { id: 'purple', color: '#8B4FD9', name: msg('보라') },
  { id: 'pink', color: '#E8558A', name: msg('분홍') },
  { id: 'brown', color: '#8A5A33', name: msg('갈색') },
] as const;
/** 고를 수 없고 가끔 저절로 나오는 색. 모두 합쳐 SECRET_INK_ODDS번에 1번 */
export const SECRET_INKS = [
  { id: 'black', color: '#262626', name: msg('검정') },
  { id: 'yellow', color: '#EDB200', name: msg('노랑') },
  { id: 'mint', color: '#12B5A6', name: msg('민트') },
  { id: 'silver', color: '#8F9BA8', name: msg('은색') },
] as const;
export const SECRET_INK_ODDS = 8;
export type InkChoice = (typeof INKS)[number]['id'];
export type Ink = InkChoice | (typeof SECRET_INKS)[number]['id'];
const ALL_INKS: readonly { id: Ink; color: string; name: Msg }[] = [...INKS, ...SECRET_INKS];
export const isInk = (v: unknown): v is Ink => ALL_INKS.some((x) => x.id === v);
export const isSecretInk = (v: unknown) => SECRET_INKS.some((x) => x.id === v);
/** 색이 저장되지 않은 옛 도장은 빨강 */
export const inkInfo = (ink: Ink = 'red') => ALL_INKS.find((x) => x.id === ink)!;
export const INK_KEY = 'practice-app/stamp-ink/v1';
export function parseInk(raw: string | null): InkChoice {
  try {
    const v: unknown = JSON.parse(raw ?? 'null');
    return INKS.find((x) => x.id === v)?.id ?? 'red';
  } catch {
    return 'red';
  }
}
/** dice: 0 이상 1 미만의 무작위 수 */
export const pickInk = (dice: number, choice: InkChoice): Ink => SECRET_INKS[Math.floor(dice * SECRET_INK_ODDS * SECRET_INKS.length)]?.id ?? choice;
/** 처음 찍을 때만 비밀 색을 뽑음. 다시 찍으면 비밀 색은 그대로, 보통 색은 지금 고른 색으로 */
export const rollInk = (choice: InkChoice, before?: { stamp?: StampKind; ink?: Ink }): Ink =>
  before?.stamp ? (before.ink && isSecretInk(before.ink) ? before.ink : choice) : pickInk(Math.random(), choice);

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

/** 도감의 한 묶음을 다 모았나 */
export const sectionDone = (book: StampBook, section: StampSection) => section.stamps.every((x) => !!book[x.kind]);

export function parseStampBook(raw: string | null): StampBook {
  try {
    const data = JSON.parse(raw ?? '{}') as Record<string, { first?: unknown; last?: unknown; n?: unknown } | null> | null;
    const out: StampBook = {};
    for (const { kind } of HIDDEN_STAMPS) {
      const e = data?.[kind];
      if (!e || !isDayKey(e.first)) continue;
      out[kind] = {
        first: e.first,
        last: isDayKey(e.last) ? e.last : e.first,
        n: typeof e.n === 'number' && Number.isInteger(e.n) && e.n > 0 ? e.n : 1,
      };
    }
    return out;
  } catch {
    return {};
  }
}

// ── 도장 앨범: 받은 도장을 날짜순으로 모두 모음 (목표를 지워도 남음) ──
export const STAMP_ALBUM_KEY = 'practice-app/stamp-album/v1';
export type AlbumItem = { id: string; kind: StampKind; day: string; ink?: Ink }; // id: 목표 id
export type StampAlbum = { items: AlbumItem[]; champ: number }; // champ: 지금까지 받은 왕관 동물 단계 (1 = 50개)
export const EMPTY_ALBUM: StampAlbum = { items: [], champ: 0 };

/** 이번 도장이 왕관 동물 차례면 그 단계. 이미 많이 모은 사람은 한 번에 한 마리씩 차례로 받음 */
export function champDue(album: StampAlbum): number | null {
  const level = album.champ + 1;
  return album.items.length + 1 >= level * CHAMP_EVERY ? level : null;
}
/** 단계 → 동물. 가장 강한 용 다음부터는 계속 용 */
export const champAt = (level: number): HiddenStamp => CHAMPS[Math.min(level, CHAMPS.length) - 1];
/** 다음 왕관 동물까지 남은 도장 수 */
export const toNextChamp = (album: StampAlbum) => Math.max(1, (album.champ + 1) * CHAMP_EVERY - album.items.length);

export function stick(album: StampAlbum, item: AlbumItem, champ = album.champ): StampAlbum {
  return { items: [...album.items.filter((x) => x.id !== item.id), item], champ };
}
export const unstick = (album: StampAlbum, id: string): StampAlbum => ({ ...album, items: album.items.filter((x) => x.id !== id) });

/** 완료한 목표인데 앨범에 없는 도장 채우기 (앨범이 생기기 전에 받은 도장) */
export function fillAlbum(album: StampAlbum, goals: { id: string; done: boolean; stamp?: StampKind; ink?: Ink; doneAt?: string; date: string }[]): StampAlbum {
  const have = new Set(album.items.map((x) => x.id));
  const add = goals.filter((g) => g.done && !have.has(g.id)).map((g) => ({ id: g.id, kind: g.stamp ?? 'dove' as const, day: g.doneAt ?? g.date, ...(g.ink && { ink: g.ink }) }));
  return add.length ? { ...album, items: [...album.items, ...add].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0)) } : album;
}

export function parseStampAlbum(raw: string | null): StampAlbum {
  try {
    const data = JSON.parse(raw ?? '{}') as { items?: unknown; champ?: unknown } | null;
    const seen = new Set<string>();
    const items = (Array.isArray(data?.items) ? data.items as (Partial<AlbumItem> | null)[] : []).flatMap((x) => {
      if (!x || typeof x.id !== 'string' || !isStampKind(x.kind) || !isDayKey(x.day) || seen.has(x.id)) return [];
      seen.add(x.id);
      return [{ id: x.id, kind: x.kind, day: x.day, ...(isInk(x.ink) && { ink: x.ink }) }];
    });
    const champ = data?.champ;
    return { items, champ: typeof champ === 'number' && Number.isInteger(champ) && champ >= 0 ? champ : 0 };
  } catch {
    return EMPTY_ALBUM;
  }
}
