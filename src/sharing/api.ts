// 1.1 나눔: 서버(Supabase) 부르기. 모든 함수는 실패하면 오류를 던지고, 화면이 sharingErrorMessage 로 안내를 보여 줌.
// - 서버 함수(RPC)는 15초 안에 답이 없으면 취소하고 Error('timeout').
// - 녹음 올리기에는 시간 제한이 없음 (느린 인터넷에서도 끝까지). 같은 목표를 올리는 중이면 새로 시작하지 않고 그 일에 합류.
// 약속 문서: supabase/SHARING.md §B.5, 서버 함수 모양은 §A.7
import { supabase } from '../auth/supabase';
import type { Reaction, ReactionStats } from '../feedbackRule';
import type { Goal } from '../goals';
import { AVATAR_BUCKET } from '../avatar/avatar';
import { dayKey } from '../practice';
import { FRIEND_RESULTS, isFileGone, JOIN_STATUSES, noteServerError, withTimeout, type FriendResult, type JoinStatus } from './errors';
import { createWithCleanup, finishedAnyway, type FoundPost } from './goalPost';
import {
  BUCKET, cleanInviteCode, cleanNicknameQuery, cleanTeamName, FEED_MAX_LIMIT, FEED_PAGE, fromServerVisibility, nextCursor, parseFeedRow,
  parseSharingStatus, postArgs, RPC_TIMEOUT_MS, signedUrlSec, TERMS_VERSION, toServerVisibility, urlUsable,
  type CachedUrl, type FeedCursor, type FeedPost, type FeedScope, type ReportReason, type ServerVisibility,
  type SharingStatus, type ShareVisibility,
} from './rules';
import { readRecording } from './upload';

export function need() {
  if (!supabase) throw new Error('서버가 연결되지 않았어요');
  return supabase;
}

/** 서버가 약속과 다른 모양을 돌려줌 (화면에는 "문제가 생겼어요") */
export const badResponse = () => new Error('bad_response');

/** 서버 함수 부르기 (15초 제한). 'app_outdated' 를 들으면 기억해 둠 (앱 업데이트 안내) */
export async function rpc(fn: string, args?: Record<string, unknown>): Promise<unknown> {
  const client = need();
  return withTimeout(RPC_TIMEOUT_MS, async (signal) => {
    const { data, error } = await client.rpc(fn, args).abortSignal(signal);
    if (error) {
      noteServerError(error);
      throw error;
    }
    return data as unknown;
  });
}

/** table(...)을 돌려주는 서버 함수의 결과 줄들 */
export async function rpcRows(fn: string, args?: Record<string, unknown>): Promise<Record<string, unknown>[]> {
  const data = await rpc(fn, args);
  if (!Array.isArray(data)) throw badResponse();
  return data.filter((r): r is Record<string, unknown> => typeof r === 'object' && r !== null);
}

/** 한 줄만 돌려주는 table(...) 함수 (create_post, create_team): supabase-js 에서는 배열이라 data[0] */
async function rpcFirst(fn: string, args?: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rows = await rpcRows(fn, args);
  if (!rows[0]) throw badResponse();
  return rows[0];
}

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.round(v)) : 0);
export const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const isAlreadyThere = (e: unknown): boolean => {
  const x = (typeof e === 'object' && e !== null ? e : {}) as { status?: unknown; statusCode?: unknown; message?: unknown };
  const m = typeof x.message === 'string' ? x.message : '';
  return x.status === 409 || x.statusCode === '409' || m.includes('Duplicate') || m.includes('already exists');
};
const toStats = (v: unknown): ReactionStats => {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return { likesGiven: num(o.likes_given), dislikesUsed: num(o.dislikes_used) };
};

// ── 가입·약관 ─────────────────────────────────────────────

export async function getSharingStatus(): Promise<SharingStatus> {
  const s = parseSharingStatus(await rpc('my_sharing_status'));
  if (!s) throw badResponse();
  return s;
}

export async function registerMember(consentToken: string | null): Promise<void> {
  await rpc('register_member', { p_terms_version: TERMS_VERSION, p_consent_token: consentToken });
}

export async function acceptTerms(): Promise<void> {
  await rpc('accept_terms', { p_version: TERMS_VERSION });
}

// ── 글 나누기 ─────────────────────────────────────────────

const inflight = new Map<string, Promise<{ postId: string }>>(); // '계정 id:목표 id' → 올리는 중인 일

export type ShareOptions = {
  userId: string; // 지금 로그인한 계정 (다른 계정의 올리기에 합류하지 않게)
  replace?: boolean; // 이미 나눈 글을 새 녹음으로 바꾸기 (옛 글은 새 글이 다 올라간 뒤 서버가 지움)
  onCreated?: (postId: string) => void; // 서버에 초안이 생긴 순간 (폰에 '올리는 중' 기록)
};

/**
 * 목표 하나를 나눔: 녹음 읽기·검사 → create_post(초안) → 녹음 올리기 → finish_post(공개).
 * - 서버에 묻기 전에 녹음(크기·형식)과 보낼 값을 먼저 검사 → 안 되면 서버에 아무것도 안 바뀜
 * - 같은 계정이 같은 목표를 올리는 중이면 그 일을 그대로 돌려줌. 실패 후 다시 부르면 서버가 같은 초안을 다시 씀
 *   (그 경로에 예전 파일이 있으면 지우고 지금 녹음을 다시 올림)
 * - replace: 새 글이 공개되는 순간 서버가 옛 글을 지우고 옛 녹음 경로를 알려 줌 → 그 파일도 지움 (실패해도 괜찮음)
 */
export function sharePost(
  goal: Goal, choice: ShareVisibility, teamId: string | null, o: ShareOptions,
): Promise<{ postId: string }> {
  const key = `${o.userId}:${goal.id}`;
  const running = inflight.get(key);
  if (running) return running;
  const job = doShare(goal, choice, teamId, o).finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

async function doShare(goal: Goal, choice: ShareVisibility, teamId: string | null, o: ShareOptions): Promise<{ postId: string }> {
  const client = need();
  if (!goal.recordingUri) throw new Error('recording_missing');
  // 서버에 묻기 전에: 녹음 크기·형식, 보낼 값 (길이·날짜·범위)
  const body = await readRecording(goal.recordingUri);
  const args = postArgs(goal, choice, teamId, body.kind, dayKey(new Date()), o.replace === true);
  if (typeof args === 'string') throw new Error(args);
  const row = await createWithCleanup(() => rpcFirst('create_post', args), cleanupMyFiles);
  const postId = strOrNull(row.post_id);
  const path = strOrNull(row.audio_path);
  if (!postId || !path) throw badResponse();
  try {
    o.onCreated?.(postId);
  } catch {
    // 화면 쪽 기록이 실패해도 올리기는 계속
  }
  // 시간 제한 없음. 409(이미 있음) = 예전 시도에서 올라간 파일 (서버가 같은 초안·같은 경로를 다시 씀).
  // 그 파일이 지금 녹음인지 알 수 없으니 지우고 한 번 다시 올림 (예전 녹음이 공개되지 않게)
  const upload = () => client.storage.from(BUCKET).upload(path, body.body, { contentType: body.kind.mime, upsert: false });
  let up = await upload();
  if (up.error && isAlreadyThere(up.error)) {
    await removeFiles([path]);
    up = await upload();
  }
  if (up.error) throw up.error;
  // 바꾸기였으면 서버가 지운 옛 글의 녹음 경로를 돌려줌
  let oldPath: string | null = null;
  try {
    oldPath = strOrNull(await rpc('finish_post', { p_post_id: postId }));
  } catch (e) {
    // 답만 못 받았고 서버에서는 다 올라갔을 수 있음 → 물어보고, 맞으면 성공 (옛 파일은 다음 정리 때 지워짐)
    if (!(await finishedAnyway(myPostForGoal, goal.id, postId, e))) throw e;
  }
  if (oldPath && oldPath !== path) await removeFiles([oldPath]).catch(() => {}); // 못 지우면 다음 정리 때
  return { postId };
}

/** 이 목표로 내가 나눈 글 (공개된 글이 먼저). 없으면 null. 다른 기기·다른 계정 기록 때문에 폰이 모르는 글을 찾을 때 */
export async function myPostForGoal(clientGoalId: string): Promise<FoundPost | null> {
  const rows = await rpcRows('my_post_for_goal', { p_client_goal_id: clientGoalId });
  const r = rows[0];
  if (!r) return null;
  const postId = strOrNull(r.post_id);
  const status = r.status === 'uploading' || r.status === 'ready' ? r.status : null;
  const visibility = typeof r.visibility === 'string' ? fromServerVisibility(r.visibility) : null;
  if (!postId || !status || !visibility) throw badResponse();
  return { postId, status, visibility, teamId: visibility === '우리팀만' ? strOrNull(r.team_id) : null };
}

/** 나눈 글의 공개 범위 바꾸기 */
export async function changeAudience(postId: string, choice: ShareVisibility, teamId: string | null): Promise<void> {
  const visibility = toServerVisibility(choice);
  if (!visibility) throw new Error('invalid_input');
  if (visibility === 'team' && !teamId) throw new Error('team_required');
  await rpc('update_post_audience', { p_post_id: postId, p_visibility: visibility, p_team_id: visibility === 'team' ? teamId : null });
}

/** 나눔 그만하기: 글을 지우고 녹음 파일도 지움 (파일 지우기에 실패하면 다음 정리 때 지움) */
export async function deletePost(postId: string): Promise<void> {
  const path = strOrNull(await rpc('delete_post', { p_post_id: postId }));
  if (!path) return;
  await removeFiles([path]).catch(() => {});
}

async function removeFiles(paths: string[], bucket: string = BUCKET): Promise<number> {
  const client = need();
  if (paths.length === 0) return 0;
  const { data, error } = await withTimeout(RPC_TIMEOUT_MS, () => client.storage.from(bucket).remove(paths));
  if (error) throw error;
  return data?.length ?? 0;
}

/** 주인 잃은 내 녹음 파일 정리 (함께 탭을 열 때 조용히). 지운 개수 */
export async function cleanupMyFiles(): Promise<number> {
  const data = await rpc('my_orphan_files');
  if (!Array.isArray(data)) throw badResponse();
  const names = data.filter((n): n is string => typeof n === 'string' && n.length > 0);
  return removeFiles(names);
}

/** 저장소의 내 폴더 비우기 (keep 파일만 남김). 지우면 목록이 줄어서 offset 은 늘 0, 최대 50번 */
export async function emptyMyFolder(bucket: string, userId: string, keep: string | null = null): Promise<void> {
  const client = need();
  for (let i = 0; i < 50; i++) {
    const { data, error } = await withTimeout(RPC_TIMEOUT_MS, (signal) =>
      client.storage.from(bucket).list(userId, { limit: 100, offset: 0 }, { signal }));
    if (error) throw error;
    const paths = (data ?? []).map((f) => f.name).filter((n) => typeof n === 'string' && n.length > 0).map((n) => `${userId}/${n}`)
      .filter((path) => path !== keep);
    if (paths.length === 0) return;
    // 하나도 못 지웠으면(권한 등) 같은 목록이 계속 나오니 멈춤
    if ((await removeFiles(paths, bucket)) === 0) return;
  }
}

/** 탈퇴 전에: 내 녹음 파일과 프로필 사진을 전부 지움 (한쪽이 실패해도 다른 쪽은 지움) */
export async function removeAllMyFiles(): Promise<void> {
  const { data: auth } = await need().auth.getSession();
  const userId = auth.session?.user.id;
  if (!userId) return;
  const done = await Promise.allSettled([BUCKET, AVATAR_BUCKET].map((bucket) => emptyMyFolder(bucket, userId)));
  const failed = done.find((r) => r.status === 'rejected');
  if (failed) throw failed.reason;
}

// ── 피드 ──────────────────────────────────────────────────

export async function getFeed(
  scope: FeedScope, o?: { teamId?: string | null; before?: FeedCursor | null; limit?: number },
): Promise<{ posts: FeedPost[]; next: FeedCursor | null }> {
  const limit = Math.min(Math.max(1, Math.floor(o?.limit ?? FEED_PAGE)), FEED_MAX_LIMIT);
  const rows = await rpcRows('get_feed', {
    p_scope: scope,
    p_team_id: o?.teamId ?? null,
    p_before_published: o?.before?.publishedAt ?? null,
    p_before_id: o?.before?.id ?? null,
    p_limit: limit,
  });
  const posts = rows.map(parseFeedRow).filter((p): p is FeedPost => p !== null);
  if (posts.length === rows.length) return { posts, next: nextCursor(posts, limit) };
  // 깨진 줄이 섞여 있으면: 다음 쪽 위치는 서버가 준 마지막 줄 기준
  const last = rows[rows.length - 1];
  const next = rows.length >= limit && strOrNull(last?.published_at) && strOrNull(last?.id)
    ? { publishedAt: last.published_at as string, id: last.id as string }
    : null;
  return { posts, next };
}

export type MyPostStat = {
  status: 'uploading' | 'ready'; visibility: ServerVisibility; teamId: string | null;
  likeCount: number; dislikeCount: number; hidden: boolean;
};

/** 내 글들의 지금 상태 (서버에 없는 글은 결과에 없음 = 지워짐). 200개씩 나눠 부름 */
export async function getMyPostStats(postIds: string[]): Promise<Record<string, MyPostStat>> {
  const out: Record<string, MyPostStat> = {};
  const ids = [...new Set(postIds.filter((id) => typeof id === 'string' && id.length > 0))];
  for (let i = 0; i < ids.length; i += 200) {
    const rows = await rpcRows('my_post_stats', { p_post_ids: ids.slice(i, i + 200) });
    for (const r of rows) {
      const id = strOrNull(r.post_id);
      const status = r.status === 'uploading' || r.status === 'ready' ? r.status : null;
      const visibility = r.visibility === 'friends' || r.visibility === 'team' || r.visibility === 'public' ? r.visibility : null;
      if (!id || !status || !visibility) continue;
      out[id] = {
        status, visibility, teamId: strOrNull(r.team_id),
        likeCount: num(r.like_count), dislikeCount: num(r.dislike_count), hidden: r.hidden === true,
      };
    }
  }
  return out;
}

const urls = new Map<string, CachedUrl>(); // 녹음 경로 → 임시 재생 주소

/**
 * 녹음 재생 주소. 받아 둔 주소가 "앞으로 들을 시간(needSec) + 1분"보다 더 남았으면 다시 씀, 아니면 새로 받음.
 * - needSec: 앞으로 들을 실제 시간(초) = 남은 길이 ÷ 재생 속도. 모르면 15분으로 봄
 * - fresh: 무조건 새로 받음 (재생 오류 때)
 */
export async function getAudioUrl(path: string, o?: { fresh?: boolean; needSec?: number }): Promise<string> {
  const cached = urls.get(path);
  if (!o?.fresh && urlUsable(cached, Date.now(), o?.needSec)) return cached!.url;
  const client = need();
  const sec = signedUrlSec(o?.needSec);
  const asked = Date.now();
  const { data, error } = await withTimeout(RPC_TIMEOUT_MS, () => client.storage.from(BUCKET).createSignedUrl(path, sec));
  // 파일이 없다 = 그 사이 글이 지워졌거나 차단·범위 바꾸기로 이제 볼 수 없음 → 서버 코드와 같은 'not_found'
  if (error) throw isFileGone(error) ? new Error('not_found') : error;
  if (!data?.signedUrl) throw badResponse();
  // 끝나는 시각은 요청을 보낸 때부터 셈 (조금 일찍 끝난다고 봐서 안전)
  urls.set(path, { url: data.signedUrl, expiresAt: asked + sec * 1000 });
  return data.signedUrl;
}

/** 받아 둔 재생 주소 전부 잊기 (로그인한 사람이 바뀔 때) */
export function clearAudioUrls(): void {
  urls.clear();
}

// ── 좋아요·싫어요 ─────────────────────────────────────────

/** 반응 누르기·바꾸기·취소(null). 서버가 계산한 개수와 내 통계를 돌려줌 */
export async function setReaction(
  postId: string, next: Reaction | null,
): Promise<{ likeCount: number; myReaction: Reaction | null; stats: ReactionStats }> {
  const data = await rpc('set_reaction', { p_post_id: postId, p_kind: next });
  if (typeof data !== 'object' || data === null) throw badResponse();
  const d = data as Record<string, unknown>;
  const my = d.my_reaction === 'like' || d.my_reaction === 'dislike' ? d.my_reaction : null;
  return { likeCount: num(d.like_count), myReaction: my, stats: toStats(d) };
}

export async function getReactionStats(): Promise<ReactionStats> {
  const data = await rpc('my_reaction_stats');
  if (typeof data !== 'object' || data === null) throw badResponse();
  return toStats(data);
}

// ── 친구 ──────────────────────────────────────────────────

export type Friend = { userId: string; nickname: string; instrument: string; state: 'friend' | 'incoming' | 'outgoing'; since: string };

export async function listFriends(): Promise<Friend[]> {
  const rows = await rpcRows('list_friends');
  const out: Friend[] = [];
  for (const r of rows) {
    const userId = strOrNull(r.user_id);
    const state = r.state === 'friend' || r.state === 'incoming' || r.state === 'outgoing' ? r.state : null;
    if (!userId || !state) continue;
    out.push({ userId, nickname: str(r.nickname), instrument: str(r.instrument), state, since: str(r.since) });
  }
  return out;
}

/** 닉네임으로 친구 요청. 결과는 오류가 아니라 상태 글자 (friendResultMessage 로 안내) */
export async function sendFriendRequest(nickname: string): Promise<FriendResult> {
  const q = cleanNicknameQuery(nickname);
  if (!q) return 'not_found'; // 2~12자가 아니면 그런 닉네임은 있을 수 없음 (서버 횟수도 아낌)
  const r = await rpc('send_friend_request', { p_nickname: q });
  if (!(FRIEND_RESULTS as readonly unknown[]).includes(r)) throw badResponse();
  return r as FriendResult;
}

export async function respondFriendRequest(fromId: string, accept: boolean): Promise<void> {
  await rpc('respond_friend_request', { p_from: fromId, p_accept: accept });
}

export async function cancelFriendRequest(toId: string): Promise<void> {
  await rpc('cancel_friend_request', { p_to: toId });
}

export async function removeFriend(userId: string): Promise<void> {
  await rpc('remove_friend', { p_user: userId });
}

// ── 팀 ────────────────────────────────────────────────────

export type Team = { id: string; name: string; role: 'owner' | 'member'; memberCount: number; inviteCode: string | null; joinedAt: string };
export type TeamMember = { userId: string; nickname: string; instrument: string; role: 'owner' | 'member'; joinedAt: string };

export async function listMyTeams(): Promise<Team[]> {
  const rows = await rpcRows('list_my_teams');
  const out: Team[] = [];
  for (const r of rows) {
    const id = strOrNull(r.team_id);
    if (!id) continue;
    out.push({
      id, name: str(r.name), role: r.role === 'owner' ? 'owner' : 'member', memberCount: num(r.member_count),
      inviteCode: strOrNull(r.invite_code), joinedAt: str(r.joined_at),
    });
  }
  return out;
}

export async function createTeam(name: string): Promise<{ teamId: string; inviteCode: string }> {
  const clean = cleanTeamName(name);
  if (!clean) throw new Error('invalid_input');
  const row = await rpcFirst('create_team', { p_name: clean });
  const teamId = strOrNull(row.team_id);
  const inviteCode = strOrNull(row.invite_code);
  if (!teamId || !inviteCode) throw badResponse();
  return { teamId, inviteCode };
}

/** 초대 코드로 들어가기. 결과는 오류가 아니라 상태 글자 (joinResultMessage 로 안내) */
export async function joinTeam(code: string): Promise<{ status: JoinStatus; teamId: string | null; teamName: string | null }> {
  const clean = cleanInviteCode(code);
  if (!clean) return { status: 'invalid', teamId: null, teamName: null }; // 모양부터 틀린 코드는 서버에 안 물어봄
  const data = await rpc('join_team', { p_code: clean });
  if (typeof data !== 'object' || data === null) throw badResponse();
  const d = data as Record<string, unknown>;
  if (!(JOIN_STATUSES as readonly unknown[]).includes(d.status)) throw badResponse();
  return { status: d.status as JoinStatus, teamId: strOrNull(d.team_id), teamName: strOrNull(d.team_name) };
}

export async function leaveTeam(teamId: string): Promise<void> {
  await rpc('leave_team', { p_team_id: teamId });
}

export async function removeTeamMember(teamId: string, userId: string): Promise<void> {
  await rpc('remove_team_member', { p_team_id: teamId, p_user_id: userId });
}

export async function rotateTeamCode(teamId: string): Promise<string> {
  const code = strOrNull(await rpc('rotate_team_code', { p_team_id: teamId }));
  if (!code) throw badResponse();
  return code;
}

export async function deleteTeam(teamId: string): Promise<void> {
  await rpc('delete_team', { p_team_id: teamId });
}

export async function listTeamMembers(teamId: string): Promise<TeamMember[]> {
  const rows = await rpcRows('list_team_members', { p_team_id: teamId });
  const out: TeamMember[] = [];
  for (const r of rows) {
    const userId = strOrNull(r.user_id);
    if (!userId) continue;
    out.push({ userId, nickname: str(r.nickname), instrument: str(r.instrument), role: r.role === 'owner' ? 'owner' : 'member', joinedAt: str(r.joined_at) });
  }
  return out;
}

// ── 차단·신고 ─────────────────────────────────────────────

export async function blockUser(userId: string): Promise<void> {
  await rpc('block_user', { p_user: userId });
}

export async function unblockUser(userId: string): Promise<void> {
  await rpc('unblock_user', { p_user: userId });
}

export async function listBlocked(): Promise<{ userId: string; nickname: string; blockedAt: string }[]> {
  const rows = await rpcRows('list_blocked');
  const out: { userId: string; nickname: string; blockedAt: string }[] = [];
  for (const r of rows) {
    const userId = strOrNull(r.user_id);
    if (userId) out.push({ userId, nickname: str(r.nickname), blockedAt: str(r.blocked_at) });
  }
  return out;
}

export async function reportPost(postId: string, reason: ReportReason): Promise<void> {
  await rpc('report_post', { p_post_id: postId, p_reason: reason });
}

export async function reportUser(userId: string, reason: ReportReason): Promise<void> {
  await rpc('report_user', { p_user: userId, p_reason: reason });
}
