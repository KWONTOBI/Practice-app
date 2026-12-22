// 좋아요·싫어요 규칙 (2026-12-21 별점에서 바꿈):
// 다른 사람의 "일일연습"에 좋아요를 (모든 사람에게 합쳐서) 10번 누를 때마다 싫어요를 1번 누를 수 있는 권한이 생김.
// 좋아요는 언제나 자유. 자기 일일연습에는 둘 다 못 누름. 서버(1.1)에서도 같은 규칙으로 검사해야 함.
export type Reaction = 'like' | 'dislike';
export type ReactionStats = { likesGiven: number; dislikesUsed: number };

export const LIKES_PER_DISLIKE = 10;

/** 지금 쓸 수 있는 싫어요 개수 */
export function availableDislikes(s: ReactionStats): number {
  const likes = Math.max(0, Math.floor(s.likesGiven));
  const used = Math.max(0, Math.floor(s.dislikesUsed));
  return Math.max(0, Math.floor(likes / LIKES_PER_DISLIKE) - used);
}

/** 이 반응을 누를 수 있나? (isOwn: 내 일일연습이면 true) */
export function canReact(s: ReactionStats, reaction: Reaction, isOwn = false): boolean {
  if (isOwn) return false;
  if (reaction === 'like') return true;
  if (reaction === 'dislike') return availableDislikes(s) > 0;
  return false;
}

/** 다음 싫어요 권한까지 남은 좋아요 수 */
export function likesToNextDislike(s: ReactionStats): number {
  const likes = Math.max(0, Math.floor(s.likesGiven));
  return LIKES_PER_DISLIKE - (likes % LIKES_PER_DISLIKE);
}

/** 이 글에 이미 누른 내 반응을 뺀 통계 (좋아요→싫어요로 바꾸면 그 좋아요는 사라짐) */
export function statsWithout(s: ReactionStats, mine: Reaction | null): ReactionStats {
  const likes = Math.max(0, Math.floor(s.likesGiven));
  const used = Math.max(0, Math.floor(s.dislikesUsed));
  return {
    likesGiven: mine === 'like' ? Math.max(0, likes - 1) : likes,
    dislikesUsed: mine === 'dislike' ? Math.max(0, used - 1) : used,
  };
}

/** 싫어요 1번이 새로 생기려면 좋아요가 몇 번 더 필요한지 (이미 남은 게 있으면 "그다음" 기준)
 *  = (max(dislikesUsed, floor(likes/10)) + 1) * 10 - likes */
export function likesNeededForNextDislike(s: ReactionStats): number {
  const likes = Math.max(0, Math.floor(s.likesGiven));
  const used = Math.max(0, Math.floor(s.dislikesUsed));
  return (Math.max(used, Math.floor(likes / LIKES_PER_DISLIKE)) + 1) * LIKES_PER_DISLIKE - likes;
}
