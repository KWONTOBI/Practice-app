// 연습 목표 데이터 모양, 목표 종류별 상세 정보, 저장된 글자(JSON)를 안전하게 목표 목록으로 바꾸는 함수.
// 저장 데이터가 깨져 있어도 앱이 꺼지지 않도록, 이상한 값은 버리고 정상인 것만 남김.

import { koT, msg, type Translate } from './i18n/fill.ts';
import type { Msg } from './i18n/messages.ts';
import { isInk, isStampKind, type Ink, type StampKind } from './stamps.ts';
import { isToneId } from './tone/tones.ts';

// 아래 목록의 글자(교재·앨범·악기 이름 등)는 저장되는 값이라 한국어 그대로 저장하고, 화면에 보일 때만 번역함 (useI18n().tx)
export const GOAL_TYPES = ['교재', '앨범', '곡', '릭', '기타'] as const;
export const LICK_SOURCES = ['교재', '곡'] as const;
export type LickSource = (typeof LICK_SOURCES)[number];

// 종류별 상세 정보 (필요한 칸만 채움)
// - 교재: book(교재 이름), bookPart(페이지·챕터)
// - 앨범: artist, album
// - 곡: artist, album, song
// - 릭: lickFrom(교재/곡) + 교재면 book·bookPart, 곡이면 artist·song
export type GoalDetails = {
  book?: string;
  bookPart?: string;
  artist?: string;
  album?: string;
  song?: string;
  lickFrom?: LickSource;
};

/** 1.1 나눔: 이 목표를 서버에 나눈 기록 (폰에만 저장) */
export type GoalShare = {
  postId: string;
  ownerId: string; // 나눈 사람(로그인 계정) id
  visibility: '친구만' | '우리팀만' | '모두';
  teamId: string | null;
  recordingUri: string; // 나눌 때의 녹음 (바뀌면 '새 녹음' 상태). 'server:글id' = 서버의 녹음이 무엇인지 모름 (늘 '새 녹음' 상태)
  status: 'uploading' | 'ready';
  sharedAt: string; // ISO
};

export type Goal = {
  id: string;
  title: string;
  type: string;
  instrument: string;
  visibility: string;
  done: boolean;
  date: string;
  details?: GoalDetails;
  recordingUri?: string; // 녹음 파일 위치 (없으면 아직 녹음 안 함)
  recordingSec?: number; // 녹음 길이(초). 나눌 때 서버에 보냄
  recordingSong?: string; // 🎧 녹음에 같이 들어간 노래 이름 (이 기기에만. 올릴 때 저작권 안내를 띄우려고)
  doneAt?: string; // 도장 받은 날 'YYYY-MM-DD' (연속 기록·달력용. 옛 데이터엔 없어서 date로 대신함)
  stamp?: StampKind; // 뽑힌 도장 그림 (없으면 비둘기). 도장을 지워도 남겨서 다시 뽑지 못하게 함
  ink?: Ink; // 도장 색 (없으면 빨강)
  practiceSec?: number; // ⏱ 타이머로 연습한 시간 합계(초)
  share?: GoalShare; // 1.1 나눔 기록
  toneId?: string; // 🎚 연습 시작·녹음 때 저절로 켤 내 톤 (tone/tones.ts). 지운 톤이면 아무 일도 안 함
};

export const TITLE_MAX = 60;
/** 상세 입력칸 최대 글자 (서버 valid_details 와 같음) */
export const DETAIL_MAX = 100;

/** 악기 목록 (목표 만들기·프로필이 같이 씀). '기타'는 "그 밖의 것"이라 직접 입력 */
export const OTHER_INSTRUMENT = '기타';
export const VISIBILITY = ['나만', '우리팀만', '모두'] as const;
/** 화면에 보일 이름. 저장해 둔 값 '모두'는 그대로 두고 "모두에게"로만 보여 줌 (2026-12-26) */
export const visibilityName = <T extends string>(v: T) => (v === '모두' ? '모두에게' : v) as T extends '모두' ? '모두에게' : T;
export const INSTRUMENTS = ['베이스 기타', '어쿠스틱 기타', '일렉트릭 기타', '드럼', '피아노', '보컬', '바이올린', '관악기', OTHER_INSTRUMENT] as const;
/** 예전에 쓰던 악기 이름 → 지금 이름 (2026-12-21에 '베이스'·'일렉 기타'를 바꿈) */
const OLD_INSTRUMENT_NAMES: Record<string, string> = { '베이스': '베이스 기타', '일렉 기타': '일렉트릭 기타' };
export const currentInstrumentName = (name: string) => OLD_INSTRUMENT_NAMES[name] ?? name;

/** 목표 제목 다듬기: 앞뒤 공백·줄바꿈 정리, 너무 길면 자름. 비어 있으면 null (저장 안 함) */
export function cleanTitle(raw: string): string | null {
  const t = raw.replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX).trim();
  return t.length > 0 ? t : null;
}

/** 목표 하나의 제목만 바꾼 새 목록 (없는 id면 그대로) */
export function renameGoal(goals: Goal[], id: string, title: string): Goal[] {
  const clean = cleanTitle(title);
  if (!clean) return goals;
  return goals.map((g) => (g.id === id ? { ...g, title: clean } : g));
}

const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const DETAIL_TEXT_KEYS = ['book', 'bookPart', 'artist', 'album', 'song'] as const;

// 종류에 맞는 칸만 남기고 앞뒤 공백 제거
export function cleanDetails(type: string, d: GoalDetails): GoalDetails | undefined {
  const pick = (...keys: (typeof DETAIL_TEXT_KEYS)[number][]) => {
    const out: GoalDetails = {};
    for (const k of keys) if (isText(d[k])) out[k] = d[k]!.trim();
    return out;
  };
  let out: GoalDetails;
  if (type === '교재') out = pick('book', 'bookPart');
  else if (type === '앨범') out = pick('artist', 'album');
  else if (type === '곡') out = pick('artist', 'album', 'song');
  else if (type === '릭' && d.lickFrom === '교재') out = { lickFrom: '교재', ...pick('book', 'bookPart') };
  else if (type === '릭' && d.lickFrom === '곡') out = { lickFrom: '곡', ...pick('artist', 'song') };
  else return undefined;
  return Object.keys(out).length > 0 ? out : undefined;
}

// 꼭 필요한 칸이 비었으면 안내 문구, 괜찮으면 null
export function validateDetails(type: string, d: GoalDetails = {}): Msg | null {
  if (type === '교재' && !isText(d.book)) return msg('교재 이름을 적어 주세요');
  if (type === '앨범' && !isText(d.artist)) return msg('아티스트(누구의 앨범인지)를 적어 주세요');
  if (type === '앨범' && !isText(d.album)) return msg('앨범 이름을 적어 주세요');
  if (type === '곡' && !isText(d.artist)) return msg('아티스트(누구의 곡인지)를 적어 주세요');
  if (type === '곡' && !isText(d.song)) return msg('곡 이름을 적어 주세요');
  if (type === '릭') {
    if (d.lickFrom === '교재' && !isText(d.book)) return msg('릭을 가져온 교재 이름을 적어 주세요');
    if (d.lickFrom === '곡' && !isText(d.song)) return msg('릭을 가져온 곡 이름을 적어 주세요');
    if (d.lickFrom !== '교재' && d.lickFrom !== '곡') return msg('릭을 어디서 가져왔는지 골라 주세요');
  }
  return null;
}

// 카드에 보여줄 한 줄 설명
export function describeGoal(type: string, d?: GoalDetails, t: Translate = koT): string {
  if (!d) return '';
  const book = [d.book && `『${d.book}』`, d.bookPart].filter(Boolean).join(' ');
  if (type === '교재') return book;
  if (type === '앨범') return [d.artist, d.album && `『${d.album}』`].filter(Boolean).join(' · ');
  if (type === '곡') return [d.artist, d.album && `『${d.album}』`, d.song && `「${d.song}」`].filter(Boolean).join(' · ');
  if (type === '릭' && d.lickFrom === '교재') return t('출처: 교재 {book}', { book }).trim();
  if (type === '릭' && d.lickFrom === '곡') return t('출처: 곡 {song}', { song: [d.artist, d.song && `「${d.song}」`].filter(Boolean).join(' ') }).trim();
  return '';
}

/** 저장된(또는 서버에서 받은) 상세 정보를 안전하게 읽음. 이상한 칸은 버림 */
export function toDetails(v: unknown): GoalDetails | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const r = v as Record<string, unknown>;
  const out: GoalDetails = {};
  for (const k of DETAIL_TEXT_KEYS) if (isText(r[k])) out[k] = r[k] as string;
  if (r.lickFrom === '교재' || r.lickFrom === '곡') out.lickFrom = r.lickFrom;
  return Object.keys(out).length > 0 ? out : undefined;
}

const SHARE_VISIBILITY = ['친구만', '우리팀만', '모두'] as const; // '친구만'은 2026-12-26에 없앴지만, 그전에 올린 글의 기록은 읽음

// 나눔 기록은 모든 칸이 맞는 모양일 때만 읽음 (하나라도 이상하면 버림)
function toShare(v: unknown): GoalShare | undefined {
  if (typeof v !== 'object' || v === null) return undefined;
  const s = v as Record<string, unknown>;
  if (![s.postId, s.ownerId, s.recordingUri, s.sharedAt].every(isText)) return undefined;
  const visibility = SHARE_VISIBILITY.find((x) => x === s.visibility);
  if (!visibility) return undefined;
  if (s.teamId !== null && !isText(s.teamId)) return undefined;
  if (s.status !== 'uploading' && s.status !== 'ready') return undefined;
  return {
    postId: s.postId as string,
    ownerId: s.ownerId as string,
    visibility,
    teamId: s.teamId as string | null,
    recordingUri: s.recordingUri as string,
    status: s.status,
    sharedAt: s.sharedAt as string,
  };
}

const positiveSec = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isFinite(v) && Math.round(v) >= 1 ? Math.round(v) : undefined;

function toGoal(v: unknown): Goal | null {
  if (typeof v !== 'object' || v === null) return null;
  const g = v as Record<string, unknown>;
  if (![g.id, g.title, g.type, g.instrument, g.visibility, g.date].every(isText)) return null;
  const details = toDetails(g.details);
  const recordingSec = positiveSec(g.recordingSec);
  const share = toShare(g.share);
  return {
    id: g.id as string,
    title: g.title as string,
    type: g.type === '서적' ? '교재' : (g.type as string), // 예전 이름 '서적'은 '교재'로 바꿔 불러옴
    instrument: currentInstrumentName(g.instrument as string), // 예전 이름은 지금 이름으로
    visibility: g.visibility === '친구만' && !share ? '나만' : (g.visibility as string), // 없앤 '친구만'은 가장 좁은 '나만'으로
    date: g.date as string,
    done: g.done === true,
    ...(details ? { details } : {}),
    ...(isText(g.recordingUri) ? { recordingUri: g.recordingUri } : {}),
    ...(recordingSec !== undefined ? { recordingSec } : {}),
    ...(isText(g.recordingUri) && isText(g.recordingSong) && g.recordingSong ? { recordingSong: g.recordingSong.slice(0, 200) } : {}),
    ...(g.done === true && typeof g.doneAt === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g.doneAt) ? { doneAt: g.doneAt } : {}),
    ...(isStampKind(g.stamp) ? { stamp: g.stamp } : {}),
    ...(isInk(g.ink) ? { ink: g.ink } : {}),
    ...(typeof g.practiceSec === 'number' && Number.isFinite(g.practiceSec) && g.practiceSec > 0 ? { practiceSec: Math.round(g.practiceSec) } : {}),
    ...(share ? { share } : {}),
    ...(isToneId(g.toneId) ? { toneId: g.toneId } : {}),
  };
}

export function parseGoals(raw: string | null): Goal[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.map(toGoal).filter((g): g is Goal => g !== null);
  } catch {
    return [];
  }
}

/**
 * 녹음 파일의 지금 주소. 아이폰은 앱을 업데이트하면 앱 폴더 이름(중간의 긴 번호)이 바뀔 수 있어서,
 * 저장해 둔 주소의 앞부분을 지금 문서 폴더로 바꿔 줌. 안드로이드·웹 주소는 바뀌지 않으니 그대로
 */
export function currentFileUri(uri: string, documentUri: string): string {
  const mark = '/Documents/';
  const doc = documentUri.endsWith('/') ? documentUri : `${documentUri}/`;
  const at = uri.indexOf(mark);
  return at >= 0 && uri.startsWith('file:') && doc.endsWith(mark) ? doc + uri.slice(at + mark.length) : uri;
}
