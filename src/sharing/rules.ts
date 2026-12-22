// 1.1 나눔(공유) 계산 로직. 화면·서버와 떨어진 순수 함수라 node 로 바로 테스트 가능 (src/sharing.test.ts).
// 서버(supabase/migrations/20261222*.sql)와 같은 규칙을 폰에서도 미리 계산해서, 안 되는 일은 서버에 묻기 전에 알려 줌.
// 약속 문서: supabase/SHARING.md §B.3

import { canReact, likesNeededForNextDislike, statsWithout, type Reaction, type ReactionStats } from '../feedbackRule.ts';
import { cleanDetails, GOAL_TYPES, toDetails, type Goal, type GoalDetails } from '../goals.ts';
import { msg } from '../i18n/fill.ts';
import type { Msg } from '../i18n/messages.ts';

export const TERMS_VERSION = '1.1'; // = private.settings terms_version
export const CONSENT_VERSION = 'guardian-1'; // = consent_version
export const BUCKET = 'recordings';
export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // = 20971520
export const MAX_DURATION_SEC = 900;
export const DETAIL_VALUE_MAX = 100;
export const INSTRUMENT_SERVER_MAX = 20;
export const FEED_PAGE = 20;
export const FEED_MAX_LIMIT = 50; // 서버 get_feed 가 한 번에 주는 최대 개수
export const SIGNED_URL_SEC = 1800;
export const URL_REUSE_MS = 10 * 60 * 1000; // 10분 + 녹음 15분 < 30분
export const RPC_TIMEOUT_MS = 15000; // 업로드에는 타임아웃 없음
export const CONSENT_TOKEN_MS = 30 * 60 * 1000;
export const LOCAL_AGE_KEY = 'practice-app/share-age/v1';
export const CONSENT_TOKEN_KEY = 'practice-app/share-consent/v1';
export const CONTACT_EMAIL = 'everypracticeandpeace@gmail.com';

const TITLE_SERVER_MAX = 60;

// ── 공개 범위 ─────────────────────────────────────────────

export type ShareVisibility = '친구만' | '우리팀만' | '모두';
export type ServerVisibility = 'friends' | 'team' | 'public';
/** 나눌 때 고르는 칸 ('나만'은 서버에 안 올림) */
export const SHARE_CHOICES: readonly ShareVisibility[] = ['친구만', '우리팀만', '모두'];
const TO_SERVER: Record<ShareVisibility, ServerVisibility> = { '친구만': 'friends', '우리팀만': 'team', '모두': 'public' };

/** 앱의 범위 → 서버 코드. '나만'·모르는 값은 null */
export function toServerVisibility(v: string): ServerVisibility | null {
  return SHARE_CHOICES.includes(v as ShareVisibility) ? TO_SERVER[v as ShareVisibility] : null;
}

/** 서버 코드 → 앱의 범위. 모르는 값은 null */
export function fromServerVisibility(v: string): ShareVisibility | null {
  return SHARE_CHOICES.find((c) => TO_SERVER[c] === v) ?? null;
}

/** 고를 수 있는 범위. 만 14세 미만은 '모두' 불가 */
export function allowedChoices(minor: boolean): ShareVisibility[] {
  return minor ? ['친구만', '우리팀만'] : [...SHARE_CHOICES];
}

/** 처음 골라 둘 범위: 목표의 범위가 허용되면 그것, 아니면 '친구만' */
export function defaultChoice(goalVisibility: string, minor: boolean): ShareVisibility {
  return allowedChoices(minor).find((c) => c === goalVisibility) ?? '친구만';
}

// ── 나이 (서버 private.minor_until_from 과 똑같이) ─────────────────

const BIRTH_YM_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const pad2 = (n: number) => String(n).padStart(2, '0');

/** 태어난 해(글자)·달(숫자) → 'YYYY-MM'. 1900년~올해만, 미래 달은 안 됨. 이상하면 null */
export function cleanBirthYm(year: string, month: number, today: string): string | null {
  const y = year.trim();
  if (!/^\d{4}$/.test(y) || !Number.isInteger(month) || month < 1 || month > 12 || !DATE_RE.test(today)) return null;
  const yy = Number(y);
  const thisYear = Number(today.slice(0, 4));
  const thisMonth = Number(today.slice(5, 7));
  if (yy < 1900 || yy > thisYear || (yy === thisYear && month > thisMonth)) return null;
  return `${y}-${pad2(month)}`;
}

/** 제한이 풀리는 날 = 태어난 달 1일 + 14년 1개월 (생일 달 내내 13세로 보는 보수적 계산). '2012-12' → '2027-01-01' */
export function minorUntil(birthYm: string): string | null {
  const m = BIRTH_YM_RE.exec(birthYm);
  if (!m) return null;
  let y = Number(m[1]) + 14;
  let mo = Number(m[2]) + 1;
  if (mo > 12) { mo = 1; y += 1; }
  return `${y}-${pad2(mo)}-01`;
}

/** 오늘 만 14세 미만인가 (today < minorUntil) */
export function isMinorOn(minorUntilDate: string | null, today: string): boolean {
  return minorUntilDate !== null && today < minorUntilDate;
}

/** 폰에 저장한 나이 답 (태어난 해·달은 저장 안 하고, 제한이 풀리는 날만) */
export type LocalAge = { minorUntil: string | null; savedAt: string };

const parseJson = (raw: string | null): Record<string, unknown> | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

export function parseLocalAge(raw: string | null): LocalAge | null {
  const v = parseJson(raw);
  if (!v) return null;
  const mu = v.minorUntil;
  if (mu !== null && !(typeof mu === 'string' && DATE_RE.test(mu))) return null;
  if (typeof v.savedAt !== 'string' || v.savedAt.length === 0) return null;
  return { minorUntil: mu, savedAt: v.savedAt };
}

/** 보호자 동의로 받은 1회용 토큰 (30분) */
export type StoredToken = { token: string; expiresAt: string }; // ISO

/** 저장된 토큰 읽기. 깨졌거나 시간이 지났으면 null */
export function parseStoredToken(raw: string | null, now: string): StoredToken | null {
  const v = parseJson(raw);
  if (!v) return null;
  if (typeof v.token !== 'string' || v.token.length === 0 || v.token.length > 200) return null;
  if (typeof v.expiresAt !== 'string') return null;
  const exp = Date.parse(v.expiresAt);
  const at = Date.parse(now);
  if (!Number.isFinite(exp) || !Number.isFinite(at) || exp <= at) return null;
  return { token: v.token, expiresAt: v.expiresAt };
}

// ── 녹음 파일 형식 ─────────────────────────────────────────

export type AudioKind = { ext: 'm4a' | 'webm'; mime: 'audio/mp4' | 'audio/webm' };
const M4A: AudioKind = { ext: 'm4a', mime: 'audio/mp4' };
const WEBM: AudioKind = { ext: 'webm', mime: 'audio/webm' };
const M4A_MIMES = ['audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac'];

/** 파일 경로 또는 MIME → 서버에 올릴 형식. 모르면 null (';codecs=…' 같은 매개변수는 무시) */
export function audioKind(uriOrMime: string): AudioKind | null {
  const v = uriOrMime.trim().toLowerCase();
  if (v.startsWith('audio/')) {
    const base = v.split(';')[0].trim();
    if (M4A_MIMES.includes(base)) return { ...M4A };
    if (base === 'audio/webm') return { ...WEBM };
    return null;
  }
  // 경로: 물음표·# 뒤는 빼고, 마지막 조각의 확장자만 봄
  const path = v.split(/[?#]/)[0];
  const name = path.slice(path.lastIndexOf('/') + 1);
  const dot = name.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = name.slice(dot + 1);
  if (ext === 'm4a' || ext === 'mp4' || ext === 'aac') return { ...M4A };
  if (ext === 'webm') return { ...WEBM };
  return null;
}

// ── 서버로 보낼 값 ──────────────────────────────────────────

/** 글자 수(코드 포인트 기준)로 자르기. 이모지를 반으로 자르지 않음 (서버 char_length 와 같은 셈) */
const clip = (s: string, max: number) => Array.from(s).slice(0, max).join('');
/** 보이지 않는 제어 문자 빼기 (서버가 [[:cntrl:]] 을 거절함) */
const noControls = (s: string) =>
  Array.from(s).filter((ch) => { const c = ch.codePointAt(0)!; return c > 0x1f && (c < 0x7f || c > 0x9f); }).join('');
/** 공백·줄바꿈을 한 칸으로, 제어 문자는 빼고, 앞뒤 공백 정리 후 max 글자 */
const tidy = (s: string, max: number) => clip(noControls(s.replace(/\s+/g, ' ')).trim(), max).trim();
const DETAIL_TEXT_KEYS = ['book', 'bookPart', 'artist', 'album', 'song'] as const;
const CLIENT_GOAL_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

// 폰 경로·practiceSec·done·doneAt 은 절대 안 보냄
export type CreatePostArgs = {
  p_client_goal_id: string;
  p_title: string;
  p_goal_type: string;
  p_details: GoalDetails | Record<string, never>;
  p_instrument: string;
  p_practice_date: string;
  p_visibility: ServerVisibility;
  p_team_id: string | null;
  p_audio_ext: 'm4a' | 'webm';
  p_duration_sec: number | null;
};

/** 상세 정보: 종류에 맞는 칸만, 값마다 앞뒤 공백 정리·100자 자르기, 빈 값은 뺌. 없으면 {} */
function serverDetails(type: string, d: GoalDetails | undefined): GoalDetails {
  const clean = cleanDetails(type, d ?? {});
  if (!clean) return {};
  const out: GoalDetails = clean.lickFrom ? { lickFrom: clean.lickFrom } : {};
  for (const k of DETAIL_TEXT_KEYS) {
    const t = tidy(clean[k] ?? '', DETAIL_VALUE_MAX);
    if (t) out[k] = t;
  }
  return out;
}

/** 목표 → create_post 인자. 보낼 수 없으면 안내 문구(Msg) */
export function postArgs(goal: Goal, choice: ShareVisibility, teamId: string | null, kind: AudioKind): CreatePostArgs | Msg {
  if (!goal.recordingUri) return msg('녹음을 찾을 수 없어요. 다시 녹음해 주세요');
  const visibility = toServerVisibility(choice);
  if (!visibility) return msg('입력한 내용을 다시 확인해 주세요');
  if (visibility === 'team' && !teamId) return msg('어느 팀에 보여 줄지 골라 주세요');
  const title = tidy(goal.title, TITLE_SERVER_MAX);
  const instrument = tidy(goal.instrument, INSTRUMENT_SERVER_MAX);
  if (!title || !instrument || !CLIENT_GOAL_ID_RE.test(goal.id)) return msg('입력한 내용을 다시 확인해 주세요');
  const sec = typeof goal.recordingSec === 'number' && Number.isFinite(goal.recordingSec) ? Math.round(goal.recordingSec) : null;
  // 서버는 종류를 교재·앨범·곡·릭·기타 다섯 개만 받음 → 직접 입력한 종류(예: 스케일)는 '기타'로 보냄
  const type = (GOAL_TYPES as readonly string[]).includes(goal.type) ? goal.type : '기타';
  return {
    p_client_goal_id: goal.id,
    p_title: title,
    p_goal_type: type,
    p_details: serverDetails(type, goal.details),
    p_instrument: instrument,
    p_practice_date: goal.date,
    p_visibility: visibility,
    p_team_id: visibility === 'team' ? teamId : null,
    p_audio_ext: kind.ext,
    p_duration_sec: sec !== null && sec >= 1 && sec <= MAX_DURATION_SEC ? sec : null,
  };
}

// ── 팀·초대 코드·닉네임 ────────────────────────────────────

export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** 초대 코드 정리: 대문자로, 영문·숫자 말고는 빼고, 8글자이고 헷갈리는 글자(O·0·I·1·L)가 없으면 그 값 */
export function cleanInviteCode(raw: string): string | null {
  const c = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return c.length === 8 && [...c].every((ch) => INVITE_ALPHABET.includes(ch)) ? c : null;
}

/** 'ABCDEFGH' → 'ABCD-EFGH' (읽어 주기 쉽게) */
export function formatInviteCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

/** 팀 이름: 공백 정리, 2~20자. 아니면 null */
export function cleanTeamName(raw: string): string | null {
  const n = noControls(raw.replace(/\s+/g, ' ')).trim();
  const len = Array.from(n).length;
  return len >= 2 && len <= 20 ? n : null;
}

/** 친구 찾기 닉네임: 앞뒤 공백 빼고 2~12자. 아니면 null */
export function cleanNicknameQuery(raw: string): string | null {
  const n = raw.trim();
  const len = Array.from(n).length;
  return len >= 2 && len <= 12 ? n : null;
}

// ── 나눔 준비 단계 ─────────────────────────────────────────

export type SharingStatus = {
  registered: boolean;
  minor: boolean;
  minorUntil: string | null;
  termsOk: boolean;
  currentTerms: string;
  hasProfile: boolean;
  suspendedUntil: string | null;
  consentOk: boolean;
  guardianEmailMasked: string | null;
};

const isStrOrNull = (v: unknown): v is string | null => v === null || typeof v === 'string';

/** 서버 my_sharing_status() 결과 → SharingStatus (모양이 이상하면 null) */
export function parseSharingStatus(row: unknown): SharingStatus | null {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) return null;
  const r = row as Record<string, unknown>;
  const bools = [r.registered, r.minor, r.terms_ok, r.has_profile, r.consent_ok];
  if (!bools.every((b) => typeof b === 'boolean')) return null;
  if (typeof r.current_terms !== 'string') return null;
  // 없는 칸(undefined)은 null 로 봄
  const minorUntilV = r.minor_until ?? null;
  const suspendedV = r.suspended_until ?? null;
  const maskedV = r.guardian_email_masked ?? null;
  if (!isStrOrNull(minorUntilV) || !isStrOrNull(suspendedV) || !isStrOrNull(maskedV)) return null;
  return {
    registered: r.registered as boolean,
    minor: r.minor as boolean,
    minorUntil: minorUntilV,
    termsOk: r.terms_ok as boolean,
    currentTerms: r.current_terms,
    hasProfile: r.has_profile as boolean,
    suspendedUntil: suspendedV,
    consentOk: r.consent_ok as boolean,
    guardianEmailMasked: maskedV,
  };
}

export type GateStep =
  | 'server_off' | 'loading' | 'error' | 'age' | 'guardian' | 'login' | 'register' | 'terms'
  | 'profile' | 'suspended' | 'consent_withdrawn' | 'ready';

/** 정지가 아직 안 끝났나. 'infinity'(영구)처럼 날짜로 못 읽으면 정지로 봄 */
function stillSuspended(until: string | null, now: string): boolean {
  if (until === null) return false;
  const end = Date.parse(until);
  if (!Number.isFinite(end)) return true;
  const at = Date.parse(now);
  return !Number.isFinite(at) || end > at;
}

/** 지금 나눔 준비가 어느 단계인지 (§B.3 게이트 순서) */
export function sharingGate(i: {
  configured: boolean; authReady: boolean; signedIn: boolean; status: SharingStatus | null;
  statusError: boolean; localAge: LocalAge | null; consentToken: string | null; today: string; now: string;
}): GateStep {
  if (!i.configured) return 'server_off';
  if (!i.authReady) return 'loading';
  if (!i.signedIn || i.status?.registered === false) {
    if (!i.localAge) return 'age';
    if (isMinorOn(i.localAge.minorUntil, i.today) && !i.consentToken) return 'guardian';
    if (!i.signedIn) return 'login';
    return 'register';
  }
  if (i.statusError) return 'error';
  if (!i.status) return 'loading';
  if (stillSuspended(i.status.suspendedUntil, i.now)) return 'suspended';
  if (!i.status.consentOk) return 'consent_withdrawn';
  if (!i.status.termsOk) return 'terms';
  if (!i.status.hasProfile) return 'profile';
  return 'ready';
}

// ── 피드 ──────────────────────────────────────────────────

export type FeedScope = 'all' | 'friends' | 'team' | 'mine';
export type FeedPost = {
  id: string;
  authorId: string;
  nickname: string | null;
  authorInstrument: string | null;
  title: string;
  goalType: string;
  details?: GoalDetails;
  instrument: string;
  practiceDate: string;
  visibility: ServerVisibility;
  teamId: string | null;
  teamName: string | null;
  audioPath: string;
  audioExt: 'm4a' | 'webm';
  durationSec: number | null;
  likeCount: number;
  dislikeCount: number | null;
  myReaction: Reaction | null;
  isMine: boolean;
  hidden: boolean;
  publishedAt: string; // 서버의 고정폭 UTC 문자열 그대로 (Date로 바꾸지 않음)
};

const isStr = (v: unknown): v is string => typeof v === 'string' && v.length > 0;
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const count = (v: number) => Math.max(0, Math.round(v));

/** get_feed 의 한 줄 → FeedPost. 깨진 줄은 null */
export function parseFeedRow(row: unknown): FeedPost | null {
  if (typeof row !== 'object' || row === null || Array.isArray(row)) return null;
  const r = row as Record<string, unknown>;
  if (![r.id, r.author_id, r.title, r.goal_type, r.instrument, r.practice_date, r.audio_path, r.published_at].every(isStr)) return null;
  const visibility = r.visibility === 'friends' || r.visibility === 'team' || r.visibility === 'public' ? r.visibility : null;
  const audioExt = r.audio_ext === 'm4a' || r.audio_ext === 'webm' ? r.audio_ext : null;
  if (!visibility || !audioExt) return null;
  if (!isCount(r.like_count) || typeof r.is_mine !== 'boolean' || typeof r.hidden !== 'boolean') return null;
  const nickname = r.nickname ?? null;
  const authorInstrument = r.author_instrument ?? null;
  const teamId = r.team_id ?? null;
  const teamName = r.team_name ?? null;
  if (![nickname, authorInstrument, teamId, teamName].every(isStrOrNull)) return null;
  const dislike = r.dislike_count ?? null;
  if (dislike !== null && !isCount(dislike)) return null;
  const duration = r.duration_sec ?? null;
  if (duration !== null && !isCount(duration)) return null;
  const my = r.my_reaction ?? null;
  if (my !== null && my !== 'like' && my !== 'dislike') return null;
  const details = toDetails(r.details);
  return {
    id: r.id as string,
    authorId: r.author_id as string,
    nickname: nickname as string | null,
    authorInstrument: authorInstrument as string | null,
    title: r.title as string,
    goalType: r.goal_type as string,
    ...(details ? { details } : {}),
    instrument: r.instrument as string,
    practiceDate: r.practice_date as string,
    visibility,
    teamId: teamId as string | null,
    teamName: teamName as string | null,
    audioPath: r.audio_path as string,
    audioExt,
    durationSec: duration === null ? null : count(duration),
    likeCount: count(r.like_count),
    dislikeCount: dislike === null ? null : count(dislike),
    myReaction: my,
    isMine: r.is_mine,
    hidden: r.hidden,
    publishedAt: r.published_at as string,
  };
}

/** 다음 쪽을 부를 때 쓰는 위치. publishedAt 은 받은 문자열 그대로 */
export type FeedCursor = { publishedAt: string; id: string };

/** 쪽이 꽉 찼으면 마지막 글 위치, 덜 찼으면(끝) null */
export function nextCursor(page: FeedPost[], limit: number): FeedCursor | null {
  if (page.length === 0 || page.length < Math.min(Math.max(1, Math.floor(limit)), FEED_MAX_LIMIT)) return null;
  const last = page[page.length - 1];
  return { publishedAt: last.publishedAt, id: last.id };
}

const desc = (a: string, b: string) => (a < b ? 1 : a > b ? -1 : 0);

/** 목록 합치기: 같은 id는 새 값으로, (publishedAt 문자열, id) 큰 것부터 */
export function mergePosts(old: FeedPost[], incoming: FeedPost[]): FeedPost[] {
  const byId = new Map<string, FeedPost>();
  for (const p of old) byId.set(p.id, p);
  for (const p of incoming) byId.set(p.id, p);
  return [...byId.values()].sort((a, b) => desc(a.publishedAt, b.publishedAt) || desc(a.id, b.id));
}

// ── 반응 (서버 트리거와 같은 계산; 7일 같은 글쓴이 한도는 서버만 앎) ─────────

export function reactionPlan(
  s: ReactionStats, mine: Reaction | null, next: Reaction | null, isOwn: boolean,
): { ok: boolean; reason: 'own_post' | 'dislike_not_allowed' | null; needLikes: number } {
  if (isOwn && next !== null) return { ok: false, reason: 'own_post', needLikes: 0 };
  if (next === 'dislike' && mine !== 'dislike') {
    const base = statsWithout(s, mine);
    const ok = canReact(base, 'dislike');
    return { ok, reason: ok ? null : 'dislike_not_allowed', needLikes: likesNeededForNextDislike(base) };
  }
  return { ok: true, reason: null, needLikes: 0 };
}

/** 반응을 바꾼 뒤의 내 통계 */
export function statsAfter(s: ReactionStats, mine: Reaction | null, next: Reaction | null): ReactionStats {
  const base = statsWithout(s, mine);
  return {
    likesGiven: base.likesGiven + (next === 'like' ? 1 : 0),
    dislikesUsed: base.dislikesUsed + (next === 'dislike' ? 1 : 0),
  };
}

/** 서버 답을 기다리지 않고 화면에 먼저 보여 줄 글 (좋아요 개수·내 반응) */
export function optimistic(p: FeedPost, next: Reaction | null): FeedPost {
  const likeCount = Math.max(0, p.likeCount - (p.myReaction === 'like' ? 1 : 0) + (next === 'like' ? 1 : 0));
  return { ...p, likeCount, myReaction: next };
}

// ── 목표 카드 상태 ─────────────────────────────────────────

export function goalShareState(goal: Goal, userId: string | null): 'none' | 'uploading' | 'shared' | 'stale' {
  const s = goal.share;
  if (!s || userId === null || s.ownerId !== userId) return 'none';
  if (s.status === 'uploading') return 'uploading';
  if (goal.recordingUri !== s.recordingUri) return 'stale';
  return 'shared';
}

/** 범위 바꾸기·나눔 그만하기를 할 수 있나 (게이트 ready 불필요: 정지·철회돼도 지울 수는 있어야 함) */
export function canManageShare(goal: Goal, userId: string | null): boolean {
  return !!goal.share && userId !== null && goal.share.ownerId === userId;
}

/** 서버의 내 글 상태를 목표에 반영. 서버에 없으면(지워진 글) share 를 뺌. 바뀐 게 없으면 같은 목표를 그대로 돌려줌 */
export function applyServerStats(
  goal: Goal, s: { visibility: string; teamId: string | null; status?: string } | undefined,
): Goal {
  const share = goal.share;
  if (!share) return goal;
  if (!s) {
    const rest = { ...goal };
    delete rest.share;
    return rest;
  }
  const visibility = fromServerVisibility(s.visibility) ?? share.visibility;
  // 올리기를 마쳤는데 폰에 기록하기 전에 앱이 꺼졌던 경우: 서버가 'ready'면 따라감
  const status = s.status === 'ready' ? 'ready' : share.status;
  if (visibility === share.visibility && s.teamId === share.teamId && status === share.status) return goal;
  return { ...goal, share: { ...share, visibility, teamId: s.teamId, status } };
}

/** 받아 둔 재생 주소를 다시 써도 되나 (10분 안) */
export function urlFresh(e: { url: string; at: number } | undefined, now: number): boolean {
  return !!e && now - e.at < URL_REUSE_MS;
}

// ── 신고 ──────────────────────────────────────────────────

export type ReportReason = 'spam' | 'abuse' | 'hate' | 'sexual' | 'violence' | 'privacy' | 'copyright' | 'child_safety' | 'other';
export const REPORT_REASONS: readonly { id: ReportReason; label: Msg }[] = [
  { id: 'spam', label: msg('스팸·광고') },
  { id: 'abuse', label: msg('욕설·괴롭힘') },
  { id: 'hate', label: msg('혐오·차별') },
  { id: 'sexual', label: msg('성적인 내용') },
  { id: 'violence', label: msg('폭력·위협') },
  { id: 'privacy', label: msg('개인정보 노출') },
  { id: 'copyright', label: msg('저작권 침해(남의 녹음·음원)') },
  { id: 'child_safety', label: msg('어린이 안전 위협') },
  { id: 'other', label: msg('기타') },
];

