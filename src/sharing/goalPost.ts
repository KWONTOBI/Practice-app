// 1.1 나눔: 폰이 아는 글과 서버의 글이 어긋났을 때 바로잡는 계산 (서버 부르기는 밖에서 넣어 줌 → node 로 테스트 가능)
// 예: '새 녹음으로 바꾸기'가 서버에서는 끝났는데 인터넷이 끊겨 답을 못 받음 → 폰은 지워진 옛 글만 알고 있고, 새 글은 그대로 보이고 있음
// 그래서 "그런 글이 없다"는 답을 들으면 바로 믿지 않고, 이 목표로 서버에 있는 글(my_post_for_goal)을 한 번 더 물어봄
import type { Goal } from '../goals.ts';
import { msg } from '../i18n/fill.ts';
import { serverErrorCode } from './errors.ts';
import { applyServerStats, relinkedShare, type ShareVisibility } from './rules.ts';

/** 이 목표로 서버에 있는 내 글 (공개된 글이 먼저) */
export type FoundPost = { postId: string; status: 'uploading' | 'ready'; visibility: ShareVisibility; teamId: string | null };
type Remove = (postId: string) => Promise<void>;
type Find = (goalId: string) => Promise<FoundPost | null>;

/**
 * 나눈 글 지우기 (나눔 그만하기·목표와 함께 지우기). 폰이 아는 글이 없으면 이 목표로 서버에 있는 글을 찾아 지움.
 * 서버에 정말 없을 때만 조용히 끝남. 물어보지 못했으면 오류를 던짐 → 지운 줄 알고 넘어가지 않게
 */
export async function deleteGoalPost(server: { remove: Remove; find: Find }, goalId: string, postId: string): Promise<void> {
  try {
    return await server.remove(postId);
  } catch (e) {
    if (serverErrorCode(e) !== 'not_found') throw e;
  }
  const found = await server.find(goalId);
  if (!found) return;
  try {
    await server.remove(found.postId);
  } catch (e) {
    if (serverErrorCode(e) !== 'not_found') throw e; // 그사이 다른 기기에서 지움
  }
}

/**
 * 폰이 아는 글이 서버에 없을 때의 나눔 기록.
 * - found: 이 목표로 서버에 있는 글 → 그 글로 다시 이음 (녹음은 무엇인지 모름 → [새 녹음으로 바꾸기]가 보임)
 * - null: 서버에 없음 → 나눔 기록을 뺌 / undefined: 못 물어봄(인터넷 등) → 그대로 두고 다음에 다시
 */
export function relinkMissing(goal: Goal, found: FoundPost | null | undefined, ownerId: string): Goal {
  if (!goal.share || found === undefined) return goal;
  if (found === null) return applyServerStats(goal, undefined);
  return { ...goal, share: { ...relinkedShare(found, ownerId, '', null, goal.share.sharedAt), status: found.status } };
}

/** 올리기의 마지막 답(finish_post)을 못 받았을 때: 서버에서는 바로 그 글이 다 올라갔나. 서버가 거절한 것이거나 못 물어보면 false */
export async function finishedAnyway(find: Find, goalId: string, postId: string, err: unknown): Promise<boolean> {
  if (serverErrorCode(err) !== null) return false;
  const found = await find(goalId).catch(() => null);
  return found?.status === 'ready' && found.postId === postId;
}

/**
 * 초안 만들기(create_post). 'rate_limited' 는 두 가지: 주인 잃은 내 파일이 너무 많음 / 하루에 나눌 수 있는 개수를 넘음.
 * 파일을 정리하고 한 번만 다시 해 봄 → 정리할 파일이 없거나 그래도 막히면 하루 한도라고 알려 줌
 */
export async function createWithCleanup<T>(create: () => Promise<T>, cleanup: () => Promise<number>): Promise<T> {
  try {
    return await create();
  } catch (e) {
    if (serverErrorCode(e) !== 'rate_limited') throw e;
    const removed = await cleanup().catch(() => null);
    if (removed === null) throw e; // 정리를 못 해 봐서 무엇 때문인지 모름
    if (removed > 0) {
      try {
        return await create();
      } catch (e2) {
        if (serverErrorCode(e2) !== 'rate_limited') throw e2;
      }
    }
    throw new Error(msg('연습 올리기는 하루에 10개까지예요. 내일 다시 해 주세요'));
  }
}
