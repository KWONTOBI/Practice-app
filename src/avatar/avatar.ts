// 닉네임 옆 프로필 그림(이모지·사진)의 계산. 순수 파일이라 node 로 테스트 가능 (src/avatar.test.ts).
// - 나만: 서버에 아무것도 안 보내고 이 기기에만 저장
// - 우리팀만 / 모두: 서버에 올림. 만 14세 미만은 '모두' 불가, 사진은 나만
import { msg } from '../i18n/fill.ts';
import type { Msg } from '../i18n/messages.ts';

/**
 * 고를 수 있는 이모지 100개. 서버의 private.avatar_emoji_ok 와 똑같아야 함 (테스트가 비교).
 * 아무거나 받지 않는 까닭: 놀리는 뜻으로 쓰이는 것을 막고, 오래된 폰에서도 보이는 것만 쓰려고
 */
export const AVATAR_EMOJI: readonly { label: Msg; items: readonly string[] }[] = [
  { label: msg('음악'), items: ['🎸', '🎹', '🥁', '🎻', '🎷', '🎺', '🎤', '🎧', '🎵', '🎶', '🎼', '📻'] },
  {
    label: msg('동물'), items: ['🐦', '🐤', '🐧', '🦉', '🦅', '🦆', '🐶', '🐱', '🐰', '🐹', '🐭', '🦊', '🐻', '🐼', '🐨', '🐯',
      '🦁', '🐮', '🐷', '🐸', '🐵', '🐺', '🦄', '🐝', '🦋', '🐢', '🐙', '🐬', '🐳', '🦖', '🐲', '🦔'],
  },
  { label: msg('얼굴'), items: ['😀', '😄', '😆', '😊', '😎', '🤓', '😴', '🤩', '😇', '😋', '🤠', '🥳', '🤖', '👻', '👽', '🎃'] },
  { label: msg('음식'), items: ['🍎', '🍓', '🍉', '🍋', '🍇', '🍍', '🍔', '🍕', '🍜', '🍙', '🍩', '🍪', '🍰', '🍦'] },
  {
    label: msg('자연·놀이'), items: ['🌸', '🌻', '🌵', '🍀', '🌈', '🌙', '⭐', '🔥', '⚡', '🌊', '🚀', '🎈', '🎁', '🏆', '⚽', '🏀', '🎨', '🎮'],
  },
  { label: msg('하트'), items: ['🧡', '💛', '💚', '💙', '💜', '🖤', '💖', '💎'] },
];
const EMOJI = new Set(AVATAR_EMOJI.flatMap((g) => g.items));
export const isAvatarEmoji = (v: unknown): v is string => typeof v === 'string' && EMOJI.has(v);

export const AVATAR_BUCKET = 'avatars';
export const AVATAR_PX = 256; // 사진은 가로세로 256 으로 줄임
export const MAX_AVATAR_BYTES = 204800; // 서버 저장소 한도와 같음
const DATA_PREFIX = 'data:image/jpeg;base64,';

// ── 누구에게 보일지 ─────────────────────────────────────────

export type AvatarAudience = '나만' | '우리팀만' | '모두';
export const AVATAR_AUDIENCES: readonly AvatarAudience[] = ['나만', '우리팀만', '모두'];

/** 고를 수 있는 범위. 만 14세 미만: 이모지는 나만·우리팀만, 사진은 나만 (서버도 같은 규칙) */
export function avatarAudiences(minor: boolean, photo: boolean): readonly AvatarAudience[] {
  if (!minor) return AVATAR_AUDIENCES;
  return photo ? ['나만'] : ['나만', '우리팀만'];
}

export const toServerAudience = (a: AvatarAudience): 'team' | 'all' | null => (a === '우리팀만' ? 'team' : a === '모두' ? 'all' : null);

// ── 고른 그림 ──────────────────────────────────────────────

/** 이모지, 또는 256×256 JPEG 사진(글자로 바꾼 것. 20KB 안팎이라 설정과 같은 곳에 저장) */
export type Picture = { emoji: string } | { photo: string };

export const isPhotoData = (v: unknown): v is string =>
  typeof v === 'string' && v.startsWith(DATA_PREFIX) && /^[A-Za-z0-9+/]+={0,2}$/.test(v.slice(DATA_PREFIX.length))
  && photoBytes(v) <= MAX_AVATAR_BYTES;

export const photoFromBase64 = (b64: string): string => DATA_PREFIX + b64;

/** 사진의 실제 크기(바이트) */
export function photoBytes(data: string): number {
  const b64 = data.slice(DATA_PREFIX.length);
  return Math.floor(b64.length * 3 / 4) - (b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0);
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** 올릴 때: 글자로 바꾼 사진 → 원래 파일 내용 */
export function photoToBuffer(data: string): ArrayBuffer {
  if (!isPhotoData(data)) throw new Error('photo_unreadable');
  const b64 = data.slice(DATA_PREFIX.length).replace(/=+$/, '');
  const out = new Uint8Array(Math.floor(b64.length * 3 / 4));
  let bits = 0;
  let have = 0;
  let at = 0;
  for (const ch of b64) {
    bits = ((bits << 6) | B64.indexOf(ch)) & 0xffffff;
    have += 6;
    if (have >= 8) {
      have -= 8;
      out[at++] = (bits >> have) & 0xff;
    }
  }
  return out.buffer;
}

/** 내려받은 사진 파일 → 글자. JPEG 가 아니거나 너무 크면 null */
export function photoFromBytes(buf: ArrayBuffer): string | null {
  const b = new Uint8Array(buf);
  if (b.length > MAX_AVATAR_BYTES || b[0] !== 0xff || b[1] !== 0xd8) return null;
  let out = '';
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : '=') + (i + 2 < b.length ? B64[n & 63] : '=');
  }
  return photoFromBase64(out);
}

/** 가운데를 정사각형으로 자를 자리 (휴대폰은 고를 때 이미 잘랐지만, 웹은 자르는 화면이 없음) */
export function centerSquare(width: number, height: number): { originX: number; originY: number; width: number; height: number } {
  const side = Math.min(width, height);
  return { originX: Math.floor((width - side) / 2), originY: Math.floor((height - side) / 2), width: side, height: side };
}

// ── 이 기기에 저장한 것 ─────────────────────────────────────

/** path: 이 사진이 서버의 어느 파일인지 (나만이면 없음) → 같은 사진이면 다시 내려받지 않고 이 기기 것을 보여 줌 */
export type LocalAvatar = { picture: Picture; audience: AvatarAudience; path?: string };

/** 계정마다 따로 저장 (한 폰을 여럿이 써도 섞이지 않게) */
export const avatarKey = (userId: string) => `practice-app/avatar/v1/${userId}`;

/** 저장된 값 읽기. 깨졌으면 null */
export function parseLocalAvatar(raw: string | null): LocalAvatar | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { picture?: { emoji?: unknown; photo?: unknown }; audience?: unknown; path?: unknown } | null;
    const audience = AVATAR_AUDIENCES.find((a) => a === v?.audience);
    if (!v || !audience) return null;
    const p = v.picture;
    if (isAvatarEmoji(p?.emoji)) return { picture: { emoji: p.emoji }, audience };
    if (!isPhotoData(p?.photo)) return null;
    return { picture: { photo: p.photo }, audience, ...(typeof v.path === 'string' && v.path ? { path: v.path } : {}) };
  } catch {
    return null;
  }
}

// ── 서버에 있는 것 ─────────────────────────────────────────

export type ServerAvatar = { emoji: string | null; path: string | null; audience: 'team' | 'all'; hidden: boolean };

/** my_avatar() 의 결과 줄. 없으면 null */
export function parseServerAvatar(row: Record<string, unknown> | undefined): ServerAvatar | null {
  if (!row) return null;
  return {
    emoji: typeof row.emoji === 'string' && row.emoji ? row.emoji : null,
    path: typeof row.photo_path === 'string' && row.photo_path ? row.photo_path : null,
    audience: row.audience === 'all' ? 'all' : 'team',
    hidden: row.hidden === true,
  };
}

/** 화면에 보일 내 그림. remotePath: 다른 기기에서 올린 사진이라 서버에서 받아 와야 함 */
export type MyAvatar = { picture: Picture | null; remotePath: string | null; audience: AvatarAudience; hidden: boolean };

/**
 * 이 기기 것과 서버 것 중 무엇을 보여 줄지.
 * - 서버를 아직 모르면(undefined, 인터넷 끊김 등) 이 기기 것
 * - 서버에 있으면 서버 것이 먼저 (다른 기기에서 바꿨을 수 있음)
 * - 서버에 없으면 '나만'으로 저장한 것만 (나눈 것이었다면 다른 기기에서 지운 것)
 */
export function resolveAvatar(local: LocalAvatar | null, server: ServerAvatar | null | undefined): MyAvatar | null {
  const mine: MyAvatar | null = local && { picture: local.picture, remotePath: null, audience: local.audience, hidden: false };
  if (server === undefined) return mine;
  const hidden = server?.hidden ?? false;
  if (server && (server.emoji || server.path)) {
    const audience = server.audience === 'all' ? '모두' : '우리팀만';
    if (server.emoji) return { picture: { emoji: server.emoji }, remotePath: null, audience, hidden };
    const same = local && 'photo' in local.picture && local.path === server.path;
    return same ? { picture: local.picture, remotePath: null, audience, hidden } : { picture: null, remotePath: server.path, audience, hidden };
  }
  if (local?.audience === '나만') return mine && { ...mine, hidden };
  return null;
}

// ── 다른 사람 것 ───────────────────────────────────────────

/** 화면에 그릴 것: 이모지, 또는 사진 주소(이 기기에 있는 글자 또는 1시간짜리 임시 주소) */
export type Shown = { emoji: string } | { uri: string };
export const shownOf = (p: Picture): Shown => ('emoji' in p ? p : { uri: p.photo });

/** 받아 둔 다른 사람 것. at: 물어본 시각, path·until: 사진의 서버 경로와 임시 주소가 끝나는 시각. shown null = 없음(또는 나에게 안 보임) */
export type PersonAvatar = { shown: Shown | null; at: number; path?: string; until?: number };

export const AVATAR_URL_SEC = 3600;
export const PEOPLE_FRESH_MS = 5 * 60 * 1000; // 5분 지나면 다시 물어봄 (그 사이 바꿨거나 범위를 줄였을 수 있음)
export const PEOPLE_BATCH = 100; // 서버가 한 번에 받는 사람 수
const URL_LEFT_MS = 10 * 60 * 1000; // 임시 주소가 이만큼은 남아 있어야 다시 씀

/** 다시 물어볼까. staleBefore: 손으로 새로고침한 시각 → 그 전에 받은 것은 5분이 안 됐어도 다시 */
export const needsPerson = (e: PersonAvatar | undefined, nowMs: number, staleBefore = 0) =>
  !e || nowMs - e.at >= PEOPLE_FRESH_MS || e.at > nowMs || e.at < staleBefore;

/** 받아 둔 사진 주소를 계속 써도 되나 (같은 사진 + 시간이 남음) → 5분마다 사진을 다시 내려받지 않게 */
export const keepsUrl = (e: PersonAvatar | undefined, path: string, nowMs: number) =>
  !!e?.shown && 'uri' in e.shown && e.path === path && (e.until ?? 0) - nowMs > URL_LEFT_MS;

/** 물어볼 사람들을 100명씩 나눔 (같은 사람은 한 번만) */
export function personBatches(ids: Iterable<string>): string[][] {
  const all = [...new Set(ids)].filter(Boolean);
  const out: string[][] = [];
  for (let i = 0; i < all.length; i += PEOPLE_BATCH) out.push(all.slice(i, i + PEOPLE_BATCH));
  return out;
}
