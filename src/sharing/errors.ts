// 1.1 나눔: 서버·저장소·폰에서 생긴 오류 → 사용자에게 보여 줄 쉬운 안내 (한국어 원문 = 번역 키, 화면에서 t()로 번역)
// 서버는 raise exception '<code>' 한 가지 모양만 씀 (supabase/SHARING.md §A.8). 순수 파일이라 node 로 테스트 가능.

import { authErrorMessage } from '../auth/profile.ts';
import { msg } from '../i18n/fill.ts';
import { KO_MESSAGES, type Msg } from '../i18n/messages.ts';

/** 서버 에러 코드 (§A.8과 같은 순서·같은 값, 30개) */
export const SERVER_ERROR_CODES = [
  'not_signed_in', 'not_registered', 'already_registered', 'terms_outdated', 'no_profile', 'suspended',
  'consent_withdrawn', 'consent_invalid', 'guardian_same_email', 'guardian_is_minor', 'not_minor', 'invalid_input',
  'text_not_allowed', 'rate_limited', 'not_found', 'own_post', 'dislike_not_allowed', 'dislike_author_limit',
  'already_shared', 'too_many_posts', 'upload_missing', 'upload_invalid', 'minor_public_not_allowed', 'team_required',
  'not_team_member', 'not_team_owner', 'too_many_teams', 'minors_closed', 'app_outdated',
  'minor_photo_not_allowed',
] as const;
export type ServerErrorCode = (typeof SERVER_ERROR_CODES)[number];

const SERVER_MESSAGES: Record<ServerErrorCode, Msg> = {
  not_signed_in: msg('로그인이 필요해요'),
  not_registered: msg('응원 준비를 먼저 마쳐 주세요'),
  already_registered: msg('이미 응원 준비가 끝난 계정이에요'),
  terms_outdated: msg('바뀐 응원 약속(이용약관)에 먼저 동의해 주세요'),
  no_profile: msg('먼저 닉네임과 주 악기를 정해 주세요'),
  suspended: msg('규칙 위반으로 응원 기능이 잠시 막혔어요. 문의 메일로 알려 주세요'),
  consent_withdrawn: msg('보호자 동의가 철회되어 응원 기능을 쓸 수 없어요'),
  consent_invalid: msg('보호자 동의 시간이 지났거나 이미 쓰였어요. 보호자 동의를 처음부터 다시 해 주세요'),
  guardian_same_email: msg('보호자 이메일과 내 이메일은 달라야 해요'),
  guardian_is_minor: msg('보호자는 만 14세 이상이어야 해요'),
  not_minor: msg('만 14세 이상이면 보호자 동의 없이 가입할 수 있어요'),
  invalid_input: msg('입력한 내용을 다시 확인해 주세요'),
  text_not_allowed: msg('쓸 수 없는 말(욕설·링크·연락처 등)이 들어 있어요'),
  rate_limited: msg('요청이 너무 많아요. 잠시 뒤에 다시 해 주세요'),
  not_found: msg('지워졌거나 볼 수 없는 연습이에요'),
  own_post: msg('내 연습에는 누를 수 없어요'),
  dislike_not_allowed: msg('싫어요를 지금은 쓸 수 없어요. 다른 사람 연습에 좋아요를 더 눌러 주세요'),
  dislike_author_limit: msg('같은 사람에게는 싫어요를 7일에 2번까지 누를 수 있어요'),
  already_shared: msg('이미 올린 목표예요'),
  too_many_posts: msg('올린 글이 너무 많아요 (200개까지). 예전 글을 정리해 주세요'),
  upload_missing: msg('녹음이 다 올라가지 않았어요. 다시 올려 주세요'),
  upload_invalid: msg('올릴 수 없는 녹음 파일이에요 (16MB까지, m4a·webm)'),
  minor_public_not_allowed: msg('만 14세 미만은 "모두에게" 올릴 수 없어요. "우리팀만"을 골라 주세요'),
  team_required: msg('어느 팀에 보여 줄지 골라 주세요'),
  not_team_member: msg('그 팀의 팀원이 아니에요'),
  not_team_owner: msg('팀장만 할 수 있어요'),
  too_many_teams: msg('팀은 만들기 5개, 들어가기 20개까지예요'),
  minors_closed: msg('지금은 만 14세 미만의 응원 기능 가입을 받지 않아요. 연습 기능은 그대로 쓸 수 있어요'),
  // 서버가 이 앱의 약관·보호자 동의 버전을 더 이상 받지 않음
  app_outdated: msg('앱을 최신 버전으로 업데이트해 주세요'),
  minor_photo_not_allowed: msg('만 14세 미만의 프로필 사진은 "나만"으로만 쓸 수 있어요'),
};

const TOO_BIG = msg('녹음이 너무 커요 (16MB까지). 조금 짧게 다시 녹음해 주세요');
const KNOWN = new Set<string>(KO_MESSAGES);

const messageOf = (err: unknown): string | null => {
  if (typeof err !== 'object' || err === null) return null;
  const m = (err as { message?: unknown }).message;
  return typeof m === 'string' ? m : null;
};

/** 서버가 던진 에러 코드 (err.message 가 정확히 코드일 때만). 아니면 null */
export function serverErrorCode(err: unknown): ServerErrorCode | null {
  const m = messageOf(err);
  return m !== null && (SERVER_ERROR_CODES as readonly string[]).includes(m) ? (m as ServerErrorCode) : null;
}

/** 저장소(storage)가 "그 파일이 없어요(또는 볼 수 없어요)"라고 함. 버킷 자체가 없는 설정 실수는 아님 */
export function isFileGone(err: unknown): boolean {
  const e = (typeof err === 'object' && err !== null ? err : {}) as { code?: unknown; statusCode?: unknown };
  const m = (messageOf(err) ?? '').toLowerCase();
  if (m.includes('bucket')) return false;
  return e.code === 'NoSuchKey' || e.statusCode === '404' || m === 'object not found';
}

/** "이 이메일로 가입한 계정이 없어요" (이미 가입한 계정으로만 로그인할 때, Supabase: 422 otp_disabled 'Signups not allowed for otp') */
export function isNoAccountError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const code = (err as { code?: unknown }).code;
  if (code === 'otp_disabled') return true;
  const m = messageOf(err);
  return m !== null && m.toLowerCase().includes('signups not allowed for otp');
}

// ── 앱 업데이트가 필요함 (서버 'app_outdated') ─────────────────────
// 한 번이라도 들으면 이번 실행 동안 계속 기억 (ShareProvider 가 듣고 '앱 업데이트' 단계를 보여 줌)
let outdatedSeen = false;
const outdatedListeners = new Set<() => void>();

/** 서버 오류를 받을 때마다 부름: 'app_outdated' 면 기억하고 알림 */
export function noteServerError(err: unknown): void {
  if (serverErrorCode(err) !== 'app_outdated') return;
  outdatedSeen = true;
  for (const f of [...outdatedListeners]) {
    try {
      f();
    } catch {
      // 듣는 쪽 오류는 무시
    }
  }
}

/** 지금까지 'app_outdated' 를 들었나 */
export function appOutdatedSeen(): boolean {
  return outdatedSeen;
}

/** 'app_outdated' 를 들으면 부를 함수 등록. 되돌려 준 함수로 해제 */
export function onAppOutdated(f: () => void): () => void {
  outdatedListeners.add(f);
  return () => { outdatedListeners.delete(f); };
}

/** 나눔에서 생긴 오류 → 안내 문구 */
export function sharingErrorMessage(err: unknown): Msg {
  // ① 서버 코드
  const code = serverErrorCode(err);
  if (code) return SERVER_MESSAGES[code];
  // ② 저장소(storage) 오류: status 는 숫자, statusCode 는 글자
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; statusCode?: unknown };
  if (e.status === 413 || e.statusCode === '413') return TOO_BIG;
  if (e.status === 415 || e.statusCode === '415') return SERVER_MESSAGES.upload_invalid;
  // ③ 폰에서 만든 오류 (src/sharing/upload*.ts, api.ts)
  const m = messageOf(err);
  if (m === 'recording_missing') return msg('녹음을 찾을 수 없어요. 다시 녹음해 주세요');
  if (m === 'recording_too_big') return TOO_BIG;
  if (m === 'unsupported_audio') return SERVER_MESSAGES.upload_invalid;
  if (m === 'timeout') return msg('인터넷이 느려요. 다시 해 볼까요?');
  // 이미 안내 문구로 만든 오류 (예: postArgs 가 돌려준 문장을 Error 로 던진 것)
  if (m !== null && KNOWN.has(m)) return m as Msg;
  // ④ 그 밖 (로그인·인터넷 등)
  return authErrorMessage(err);
}

/** 사람에 대한 일(친구 요청 답하기·차단·신고)에서 생긴 오류: 'not_found' 는 연습이 아니라 사람·요청이 없다는 뜻 */
export function personErrorMessage(err: unknown): Msg {
  if (serverErrorCode(err) === 'not_found') return msg('취소된 요청이거나 지금은 찾을 수 없는 사람이에요');
  return sharingErrorMessage(err);
}

/** 프로필 이모지·사진을 정하거나 신고할 때 생긴 오류 (위 문구들은 녹음·연습에 맞춰져 있어서 따로) */
export function avatarErrorMessage(err: unknown, about: 'mine' | 'other' = 'mine'): Msg {
  const code = serverErrorCode(err);
  if (about === 'other') return code === 'not_found' ? msg('그사이 바뀌었거나 지워진 이모지·사진이에요') : sharingErrorMessage(err);
  const e = (typeof err === 'object' && err !== null ? err : {}) as { status?: unknown; statusCode?: unknown };
  // 400·403: 사진을 고르고 1시간이 지났거나 올릴 수 없는 파일
  const storage = [400, 403, 413, 415].some((n) => e.status === n || e.statusCode === String(n));
  if (code === 'not_found' || code === 'upload_missing' || code === 'upload_invalid' || (!code && storage)) return msg('사진을 올리지 못했어요. 사진을 다시 골라 주세요');
  if (code === 'minor_public_not_allowed') return msg('만 14세 미만은 "모두에게"를 고를 수 없어요');
  if (messageOf(err) === 'photo_unreadable') return msg('이 사진은 열 수 없어요. 다른 사진을 골라 주세요');
  return sharingErrorMessage(err);
}

// ── 친구 요청 결과 (에러 아님) ─────────────────────────────────

export const FRIEND_RESULTS = ['sent', 'accepted', 'already_friends', 'already_sent', 'not_found', 'self', 'blocked_by_me', 'limit'] as const;
export type FriendResult = (typeof FRIEND_RESULTS)[number];
const FRIEND_MESSAGES: Record<FriendResult, Msg> = {
  sent: msg('요청을 보냈어요'),
  accepted: msg('친구가 되었어요! 🎉'),
  already_friends: msg('이미 친구예요'),
  already_sent: msg('이미 요청을 보냈어요'),
  not_found: msg('그 닉네임을 찾지 못했어요. 글자를 정확히 확인해 주세요'),
  self: msg('나에게는 친구 요청을 보낼 수 없어요'),
  blocked_by_me: msg('차단한 사람이에요. 차단을 먼저 풀어 주세요'),
  limit: msg('요청이 너무 많아요. 내일 다시 해 주세요'),
};
export function friendResultMessage(r: FriendResult): Msg {
  return FRIEND_MESSAGES[r];
}

// ── 팀 들어가기 결과 (에러 아님) ───────────────────────────────

export const JOIN_STATUSES = ['joined', 'already', 'invalid', 'full', 'too_many_teams', 'rate_limited'] as const;
export type JoinStatus = (typeof JOIN_STATUSES)[number];
const JOIN_MESSAGES: Record<JoinStatus, Msg> = {
  joined: msg('{team} 팀에 들어왔어요! 🎉'),
  already: msg('이미 들어가 있는 팀이에요'),
  invalid: msg('초대 코드가 맞지 않아요. 다시 확인해 주세요'),
  full: msg('팀 인원이 가득 찼어요 (최대 50명)'),
  too_many_teams: SERVER_MESSAGES.too_many_teams,
  rate_limited: msg('시도가 너무 많아요. 1시간 뒤에 다시 해 주세요'),
};
export function joinResultMessage(r: JoinStatus, teamName: string | null): { msg: Msg; params?: Record<string, string> } {
  if (r === 'joined') return { msg: JOIN_MESSAGES.joined, params: { team: teamName ?? '' } };
  return { msg: JOIN_MESSAGES[r] };
}

// ── 시간 제한 ──────────────────────────────────────────────

/** 일을 ms 안에 못 끝내면 신호(signal)로 취소하고 Error('timeout'). 취소를 무시하는 일이어도 기다리지 않고 끝냄 */
export function withTimeout<T>(ms: number, run: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
  const ac = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => { ac.abort(); reject(new Error('timeout')); }, ms);
  });
  const work = Promise.resolve().then(() => run(ac.signal)).then(
    (v) => v,
    // 취소 때문에 생긴 오류는 'timeout' 으로 바꿈
    (err: unknown) => { throw ac.signal.aborted ? new Error('timeout') : err; },
  );
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
