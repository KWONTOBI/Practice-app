// 별점 규칙: 별점 5점을 (모든 사람에게 합쳐서) 10번 줄 때마다
// 낮은 별점(1~2점)을 1번 줄 수 있는 권한이 생김. 3~5점은 언제나 자유롭게 줄 수 있음.
export type RatingStats = { fiveStarsGiven: number; lowStarsUsed: number };

export const REQUIRED_FIVE_STARS = 10;
export const LOW_STAR_MAX = 2; // 이 점수 이하가 "낮은 별점"

export function availableLowStars(s: RatingStats): number {
  return Math.max(0, Math.floor(s.fiveStarsGiven / REQUIRED_FIVE_STARS) - s.lowStarsUsed);
}

export function canGiveRating(s: RatingStats, stars: number): boolean {
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return false;
  if (stars > LOW_STAR_MAX) return true;
  return availableLowStars(s) > 0;
}

export function remainingToNextLowStar(s: RatingStats): number {
  return REQUIRED_FIVE_STARS - (s.fiveStarsGiven % REQUIRED_FIVE_STARS);
}
