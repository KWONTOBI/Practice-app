// 1.1 나눔(공유) 계산 로직. 화면·서버와 떨어진 순수 함수라 node 로 바로 테스트 가능 (src/sharing.test.ts).
// 서버(supabase/migrations/20261222*.sql)와 같은 규칙을 폰에서도 미리 계산해서, 안 되는 일은 서버에 묻기 전에 알려 줌.
// 약속 문서: supabase/SHARING.md §B.3

import { canReact, likesNeededForNextDislike, statsWithout, type Reaction, type ReactionStats } from '../feedbackRule.ts';
import { cleanDetails, GOAL_TYPES, toDetails, type Goal, type GoalDetails, type GoalShare } from '../goals.ts';
import { msg } from '../i18n/fill.ts';
import type { Msg } from '../i18n/messages.ts';

export const TERMS_VERSION = '1.1'; // = private.settings terms_version
export const CONSENT_VERSION = 'guardian-1'; // = consent_version
export const BUCKET = 'recordings';
export const MAX_UPLOAD_BYTES = 16 * 1024 * 1024; // = 16777216 (서버 버킷·finish_post 와 같음)
export const MAX_DURATION_SEC = 900; // 15분 (넘으면 폰에서 거절)
export const MAX_GOAL_AGE_DAYS = 365; // 이보다 오래된 목표는 못 나눔 (서버는 UTC 기준 366일 → 하루 여유)
export const DETAIL_VALUE_MAX = 100;
export const INSTRUMENT_SERVER_MAX = 20;
export const FEED_PAGE = 20;
export const FEED_MAX_LIMIT = 50; // 서버 get_feed 가 한 번에 주는 최대 개수
// 재생 주소: 기본 30분짜리. 받아 둔 주소는 "앞으로 들을 시간 + 1분" 넘게 남았을 때만 다시 씀 (urlUsable).
// 앞으로 들을 시간을 모르면 15분(가장 긴 녹음, 1배속)으로 봄. 느리게 듣거나 오래 멈췄다 들으면 그만큼 새 주소를 받음
export const SIGNED_URL_SEC = 1800;
export const MAX_SIGNED_URL_SEC = 3600; // 0.5배속으로 15분 녹음을 들어도 끊기지 않게, 필요하면 1시간까지
export const URL_MARGIN_SEC = 60;
export const RPC_TIMEOUT_MS = 15000; // 업로드에는 타임아웃 없음
export const CONSENT_TOKEN_MS = 30 * 60 * 1000;
export const LOCAL_AGE_KEY = 'practice-app/share-age/v1';
export const CONSENT_TOKEN_KEY = 'practice-app/share-consent/v1';
export const CONTACT_EMAIL = 'everypracticeandpeace@gmail.com';

const TITLE_SERVER_MAX = 60;

// ── 공개 범위 ─────────────────────────────────────────────

/** 서버에 올린 글의 범위. '친구만'은 이제 고를 수 없음 (2026-12-26). 그전에 올린 글만 그대로 보여 줌 */
export type ShareVisibility = '친구만' | '우리팀만' | '모두';
export type ServerVisibility = 'friends' | 'team' | 'public';
/** 화면에서 고르는 칸. '나만' = 서버에 안 올림 (이미 올린 글이면 내림) */
export type ShareChoice = '나만' | '우리팀만' | '모두';
export const SHARE_CHOICES: readonly ShareChoice[] = ['나만', '우리팀만', '모두'];
const TO_SERVER: Record<ShareVisibility, ServerVisibility> = { '친구만': 'friends', '우리팀만': 'team', '모두': 'public' };
const ON_SERVER = Object.keys(TO_SERVER) as ShareVisibility[];

/** 앱의 범위 → 서버 코드. '나만'·모르는 값은 null */
export function toServerVisibility(v: string): ServerVisibility | null {
  return ON_SERVER.includes(v as ShareVisibility) ? TO_SERVER[v as ShareVisibility] : null;
}

/** 서버 코드 → 앱의 범위. 모르는 값은 null */
export function fromServerVisibility(v: string): ShareVisibility | null {
  return ON_SERVER.find((c) => TO_SERVER[c] === v) ?? null;
}

/** 고를 수 있는 범위. 만 14세 미만은 '모두' 불가 */
export function allowedChoices(minor: boolean): ShareChoice[] {
  return SHARE_CHOICES.filter((c) => !(minor && c === '모두'));
}

/** 처음 골라 둘 범위: 목표의 범위가 허용되면 그것, 아니면 가장 좁은 '나만' */
export function defaultChoice(goalVisibility: string, minor: boolean): ShareChoice {
  return allowedChoices(minor).find((c) => c === goalVisibility) ?? '나만';
}

/** 글을 내린(또는 서버에서 없어진) 목표: 나눔 기록을 빼고 범위도 '나만'으로 */
export function unshared(goal: Goal): Goal {
  const rest: Goal = { ...goal, visibility: '나만' };
  delete rest.share;
  return rest;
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

/** minorUntil 의 반대: 제한이 풀리는 날 → 태어난 해·달 'YYYY-MM' (14년 1개월 앞). '2027-01-01' → '2012-12'. 이상하면 null
 *  폰에 저장한 만 14세 미만 답을 보호자 화면에 그대로 보여 줄 때 씀 (아이가 나이를 다시 못 고르게) */
export function birthYmFromMinorUntil(minorUntilDate: string): string | null {
  if (!DATE_RE.test(minorUntilDate)) return null;
  let y = Number(minorUntilDate.slice(0, 4)) - 14;
  let mo = Number(minorUntilDate.slice(5, 7)) - 1;
  if (mo < 1 || mo > 11) {
    if (mo !== 0) return null; // 13월 같은 이상한 달
    mo = 12;
    y -= 1;
  }
  return `${y}-${pad2(mo)}`;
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

/**
 * 가입한 계정으로 로그인했거나, 가입했거나, 로그아웃한 뒤에 폰에 남길 나이 답.
 * - 만 14세 이상 답은 지움: 같은 폰을 쓰는 동생이 어른으로 가입하지 않게 다시 물어봄
 * - 만 14세 미만 답은 남김: 나이를 바꿔 적어 보호자 동의를 건너뛰지 못하게
 */
export function ageToKeep(age: LocalAge | null, today: string): LocalAge | null {
  return age && isMinorOn(age.minorUntil, today) ? age : null;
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

/**
 * 나눔 약속(가입) 때 서버에 보낼 보호자 토큰.
 * - 만 14세 미만 답: 폰에서 시간이 지나 보여도 저장된 토큰을 그대로 보냄 (서버가 판단). 토큰이 아예 없으면 가입하지 않음
 *   → 절대 토큰 없이(null) 가입하지 않음 (서버는 토큰이 없으면 어른으로 만듦)
 * - 만 14세 이상 답: 아직 유효한 토큰만, 없으면 null
 * - 나이 답이 없음: 가입하지 않음 (나이 단계부터)
 */
export function registerToken(
  localAge: LocalAge | null, token: StoredToken | null, today: string, nowMs: number,
): { token: string | null } | { error: 'consent_invalid' | 'age_missing' } {
  if (!localAge) return { error: 'age_missing' };
  if (isMinorOn(localAge.minorUntil, today)) return token ? { token: token.token } : { error: 'consent_invalid' };
  return { token: token && Date.parse(token.expiresAt) > nowMs ? token.token : null };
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
  p_replace: boolean; // 이미 나눈 글을 새 녹음으로 바꾸기 (서버가 새 글을 다 올린 뒤 옛 글을 지움)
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

/** 'YYYY-MM-DD' 에서 n일 전 (UTC로 셈: 날짜만 다룸) */
function daysBefore(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) - n * 86_400_000).toISOString().slice(0, 10);
}

/** 이 날짜의 목표를 나눌 수 있나: 오늘(폰 날짜)보다 365일 넘게 오래되면 안 됨. 날짜가 이상하면 false */
export function canShareGoalDate(date: string, today: string): boolean {
  if (!DATE_RE.test(date) || Number.isNaN(Date.parse(date))) return false;
  if (!DATE_RE.test(today) || Number.isNaN(Date.parse(today))) return true; // 오늘을 모르면 서버가 판단
  return date >= daysBefore(today, MAX_GOAL_AGE_DAYS);
}

/** 목표 → create_post 인자. 보낼 수 없으면 안내 문구(Msg). today = 폰의 오늘 (dayKey) */
export function postArgs(
  goal: Goal, choice: ShareVisibility, teamId: string | null, kind: AudioKind, today: string, replace = false,
): CreatePostArgs | Msg {
  if (!goal.recordingUri) return msg('녹음을 찾을 수 없어요. 다시 녹음해 주세요');
  const visibility = toServerVisibility(choice);
  if (!visibility) return msg('입력한 내용을 다시 확인해 주세요');
  if (visibility === 'team' && !teamId) return msg('어느 팀에 보여 줄지 골라 주세요');
  const title = tidy(goal.title, TITLE_SERVER_MAX);
  const instrument = tidy(goal.instrument, INSTRUMENT_SERVER_MAX);
  if (!title || !instrument || !CLIENT_GOAL_ID_RE.test(goal.id)) return msg('입력한 내용을 다시 확인해 주세요');
  if (!DATE_RE.test(goal.date) || Number.isNaN(Date.parse(goal.date))) return msg('입력한 내용을 다시 확인해 주세요');
  if (!canShareGoalDate(goal.date, today)) return msg('1년보다 오래된 목표는 올릴 수 없어요');
  const sec = typeof goal.recordingSec === 'number' && Number.isFinite(goal.recordingSec) ? Math.round(goal.recordingSec) : null;
  // 15분이 넘는 녹음은 거절. 길이를 모르는 옛 녹음(1.0)·이상한 값(0초 이하)만 null 로 보냄
  if (sec !== null && sec > MAX_DURATION_SEC) return msg('녹음이 너무 길어요 (15분까지). 조금 짧게 다시 녹음해 주세요');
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
    p_duration_sec: sec !== null && sec >= 1 ? sec : null,
    p_replace: replace,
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
  | 'server_off' | 'loading' | 'update_app' | 'error' | 'age' | 'guardian' | 'login' | 'register' | 'terms'
  | 'profile' | 'suspended' | 'consent_withdrawn' | 'ready';

/** 버전 비교 ('1.10' > '1.9'). 점(.)으로 나눠 앞에서부터: 둘 다 숫자면 숫자로, 아니면 글자로. 빈 칸은 '0'. 음수·0·양수 */
export function compareVersions(a: string, b: string): number {
  const pa = a.trim().split('.');
  const pb = b.trim().split('.');
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i] ?? '0';
    const y = pb[i] ?? '0';
    if (/^\d+$/.test(x) && /^\d+$/.test(y)) {
      const d = Number(x) - Number(y);
      if (d !== 0) return d > 0 ? 1 : -1;
    } else if (x !== y) {
      return x > y ? 1 : -1;
    }
  }
  return 0;
}

/** 정지가 아직 안 끝났나. 'infinity'(영구)처럼 날짜로 못 읽으면 정지로 봄 */
function stillSuspended(until: string | null, now: string): boolean {
  if (until === null) return false;
  const end = Date.parse(until);
  if (!Number.isFinite(end)) return true;
  const at = Date.parse(now);
  return !Number.isFinite(at) || end > at;
}

/**
 * 지금 나눔 준비가 어느 단계인지 (§B.3 게이트 순서)
 * - appOutdated: 서버가 'app_outdated'(이 앱의 약관·동의 버전을 더 안 받음)라고 한 적이 있음 → 앱 업데이트 안내
 * - 로그인했고 서버가 '가입함'이라고 하면 폰의 나이 답·토큰과 상관없이 회원 단계로 감 (가입한 아이가 다시 로그인하는 경우)
 */
export function sharingGate(i: {
  configured: boolean; authReady: boolean; appOutdated: boolean; signedIn: boolean; status: SharingStatus | null;
  statusError: boolean; localAge: LocalAge | null; consentToken: string | null; today: string; now: string;
}): GateStep {
  if (!i.configured) return 'server_off';
  if (!i.authReady) return 'loading';
  if (i.appOutdated) return 'update_app';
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
  // 서버 약관이 이 앱보다 새것이면 이 앱으로는 동의할 수 없음 → 업데이트
  if (!i.status.termsOk) return compareVersions(i.status.currentTerms, TERMS_VERSION) > 0 ? 'update_app' : 'terms';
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

/** 반응 한 번: 누르기 전(from) → 누른 뒤(to). 실패했으면 to 를 그 글의 실제 값으로 고침 (대개 from 그대로) */
export type ReactionChange = { from: Reaction | null; to: Reaction | null };

/**
 * 겹쳐 보낸 반응들을 반영한 내 통계. 처음 알던 값(base)에서 다시 세서, 실패한 것만 빠짐
 * → 서버에서 통계를 다시 못 받아도(인터넷 끊김) 안 된 좋아요가 남지 않음
 */
export function statsWithChanges(base: ReactionStats, changes: readonly ReactionChange[]): ReactionStats {
  return changes.reduce((s, c) => statsAfter(s, c.from, c.to), base);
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

/**
 * 서버에 이미 있는 글(already_shared)로 다시 이을 때의 나눔 기록.
 * 그 글의 녹음이 폰의 지금 녹음(uri)인지는 서버가 알려 주지 않음 → 폰이 바로 그 글로 바로 이 녹음을 올리던 중이었을 때만
 * 지금 녹음으로 적고, 아니면 'server:글id'로 적음 → goalShareState 가 'stale' → [새 녹음으로 바꾸기]가 보임
 */
export function relinkedShare(
  found: { postId: string; visibility: ShareVisibility; teamId: string | null }, ownerId: string, uri: string,
  old: GoalShare | null, sharedAt: string,
): GoalShare {
  const same = !!old && old.ownerId === ownerId && old.postId === found.postId && old.recordingUri === uri;
  return {
    postId: found.postId, ownerId, visibility: found.visibility, teamId: found.teamId,
    recordingUri: same ? uri : `server:${found.postId}`, // 빈 글자는 안 됨 (목표를 읽을 때 기록이 통째로 버려짐)
    status: 'ready', sharedAt,
  };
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
  if (!s) return unshared(goal);
  const visibility = fromServerVisibility(s.visibility) ?? share.visibility;
  // 올리기를 마쳤는데 폰에 기록하기 전에 앱이 꺼졌던 경우: 서버가 'ready'면 따라감
  const status = s.status === 'ready' ? 'ready' : share.status;
  if (visibility === share.visibility && s.teamId === share.teamId && status === share.status) return goal;
  return { ...goal, share: { ...share, visibility, teamId: s.teamId, status } };
}

/** 받아 둔 재생 주소: expiresAt = 끝나는 시각(ms) */
export type CachedUrl = { url: string; expiresAt: number };

/** 앞으로 들을 시간(초). 이상한 값이면 15분 (가장 긴 녹음, 1배속) */
const needOf = (needSec: number | undefined) =>
  typeof needSec === 'number' && Number.isFinite(needSec) && needSec >= 0 ? needSec : MAX_DURATION_SEC;

/** 받아 둔 재생 주소를 다시 써도 되나: 앞으로 들을 시간(needSec) + 1분보다 더 남았을 때만 */
export function urlUsable(e: CachedUrl | undefined, nowMs: number, needSec?: number): boolean {
  return !!e && e.expiresAt - nowMs >= (needOf(needSec) + URL_MARGIN_SEC) * 1000;
}

/** 새로 받을 재생 주소의 길이(초): 기본 30분, 앞으로 들을 시간이 길면 그만큼 (1시간까지) */
export function signedUrlSec(needSec?: number): number {
  return Math.min(MAX_SIGNED_URL_SEC, Math.max(SIGNED_URL_SEC, Math.ceil(needOf(needSec)) + 2 * URL_MARGIN_SEC));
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

