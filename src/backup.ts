// 💾 기록 백업: 목표·연습 시간·도장·내 톤을 글자(JSON) 하나로 묶고, 다시 합치는 계산. 테스트: node src/goals.test.ts
// - 녹음 소리와 보관함(MP3·NAM·IR) 파일은 너무 커서 넣지 않음 → 톤은 파일 이름만 기억하고, 같은 이름의 파일을 다시 넣으면 찾음
// - 되살릴 때는 합치기만 함: 이 폰에 있는 기록은 지우거나 바꾸지 않음
import { parseGoals, type Goal } from './goals.ts';
import { mergeHatched } from './hatch.ts';
import { parsePet, type Pet } from './pet.ts';
import { parsePracticeLog, type PracticeLog } from './practice.ts';
import { HIDDEN_STAMPS, parseStampAlbum, parseStampBook, type StampAlbum, type StampBook } from './stamps.ts';
import { mergeTones, parseToneList, type Tone } from './tone/tones.ts';

export type Records = { goals: Goal[]; log: PracticeLog; book: StampBook; album: StampAlbum; pet: Pet; tones: Tone[] };
const APP = 'practice-and-peace';
const VERSION = 1;
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024; // 이보다 크면 백업 파일이 아님

/** 비둘기·태어난 동물에서 이 폰에만 맞는 값(마지막으로 연 날)은 뺌 */
const portable = ({ visit: _v, welcome: _w, ...rest }: Pet): Pet => rest;

export const backupName = (day: string) => `${APP}-${day}.json`;

export function makeBackup(r: Records, at: string): string {
  // 녹음 주소와 공유 기록은 이 폰에서만 맞는 값이라 뺌
  const goals = r.goals.map(({ recordingUri: _u, recordingSec: _s, recordingSong: _n, share: _h, ...rest }) => rest);
  return JSON.stringify({ app: APP, v: VERSION, at, goals, log: r.log, book: r.book, album: r.album, pet: portable(r.pet), tones: r.tones });
}

/** 파일 내용 읽기. 'bad' = 우리 백업이 아니거나 깨짐, 'newer' = 더 새 앱에서 만든 백업 */
export function readBackup(raw: string): Records | 'bad' | 'newer' {
  let d: Record<string, unknown> | null;
  try {
    d = JSON.parse(raw.replace(/^\uFEFF/, '')) as Record<string, unknown> | null;
  } catch {
    return 'bad';
  }
  if (d?.app !== APP || typeof d.v !== 'number' || !Array.isArray(d.goals)) return 'bad';
  if (d.v > VERSION) return 'newer';
  const part = (k: string) => JSON.stringify(d[k] ?? null);
  return {
    // 누가 파일을 고쳐서 넣었더라도 녹음 주소·공유 기록은 받지 않음 (엉뚱한 파일을 지우거나 열지 않게)
    goals: parseGoals(part('goals')).map(({ recordingUri: _u, recordingSec: _s, recordingSong: _n, share: _h, ...rest }) => rest),
    log: parsePracticeLog(part('log')),
    book: parseStampBook(part('book')),
    album: parseStampAlbum(part('album')),
    pet: portable(parsePet(part('pet'))),
    tones: parseToneList(d.tones),
  };
}

/** 이 폰 기록(mine)에 백업을 합침. 같은 백업을 여러 번 넣어도 결과가 같음 */
export function mergeRecords(mine: Records, b: Records): Records {
  const have = new Set(mine.goals.map((g) => g.id));
  const added = b.goals.filter((g) => !have.has(g.id) && !!have.add(g.id));
  // 목표 id는 만든 시각이라 큰 것이 새 것 → 새 목표가 위로
  const goals = added.length ? [...mine.goals, ...added].sort((x, y) => Number(y.id) - Number(x.id) || 0) : mine.goals;

  const log = { ...mine.log };
  for (const [day, sec] of Object.entries(b.log)) log[day] = Math.max(log[day] ?? 0, sec); // 더하면 두 번 넣을 때 두 배가 됨

  const book = { ...mine.book };
  for (const { kind } of HIDDEN_STAMPS) {
    const x = book[kind], y = b.book[kind];
    if (y) book[kind] = x ? { first: x.first < y.first ? x.first : y.first, last: x.last > y.last ? x.last : y.last, n: Math.max(x.n, y.n) } : y;
  }

  // 이 폰에서 도장을 도로 지운 목표의 도장은 되살리지 않음
  const undone = new Set(goals.filter((g) => !g.done).map((g) => g.id));
  const stuck = new Set(mine.album.items.map((x) => x.id));
  const stamps = b.album.items.filter((x) => !stuck.has(x.id) && !undone.has(x.id));
  const album = {
    items: stamps.length ? [...mine.album.items, ...stamps].sort((x, y) => (x.day < y.day ? -1 : x.day > y.day ? 1 : 0)) : mine.album.items,
    champ: Math.max(mine.album.champ, b.album.champ),
  };
  const hatched = mergeHatched(mine.pet.hatched ?? [], b.pet.hatched ?? []);
  const friend = mine.pet.friend ?? b.pet.friend;
  const pet = { ...mine.pet, seen: Math.max(mine.pet.seen, b.pet.seen), ...(hatched.length > 0 && { hatched }), ...(friend && { friend }) };
  return { goals, log, book, album, pet, tones: mergeTones(mine.tones, b.tones) };
}
