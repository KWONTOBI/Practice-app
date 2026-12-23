// 🐣 내 비둘기: 연습한 날이 쌓이면 알에서 비둘기로 자람. 쉬어도 작아지거나 슬퍼하지 않음. 테스트: node src/goals.test.ts
import { addDays, isDayKey } from './practice.ts';

export const PET_KEY = 'practice-app/pet/v1';
export const PET_DAYS = [0, 1, 3, 10, 30, 100] as const; // 알, 금 간 알, 갓 깬 아기, 병아리, 어린 비둘기, 헤드폰 비둘기
export const LAST_STAGE = PET_DAYS.length - 1;
export const MISS_DAYS = 3; // 이만큼 만에 앱을 열면 "보고 싶었어요!"

/** seen: 주인이 본 단계 (이보다 크면 '자랐어요'), visit: 앱을 마지막으로 연 날, welcome: 반겨 줄 날 */
export type Pet = { seen: number; visit?: string; welcome?: string };

const stageAt = (days: number) => PET_DAYS.filter((d) => days >= d).length - 1;
/** 목표를 지워서 날 수가 줄어도 다시 작아지지 않음 */
export const petStage = (pet: Pet, days: number) => Math.max(pet.seen, stageAt(days));
/** 다음 단계까지 남은 날. 다 자랐으면 null */
export const daysToGrow = (stage: number, days: number) => (stage >= LAST_STAGE ? null : Math.max(1, PET_DAYS[stage + 1] - days));

/** 앱을 열 때마다 (다시 돌아올 때도) 부름 */
export function visitPet(pet: Pet, today: string): Pet {
  if (pet.visit === today) return pet;
  const missed = !!pet.visit && pet.visit <= addDays(today, -MISS_DAYS);
  return { seen: pet.seen, visit: today, ...(missed && { welcome: today }) };
}

export function parsePet(raw: string | null): Pet {
  try {
    const p = JSON.parse(raw ?? '{}') as Partial<Pet> | null;
    const seen = typeof p?.seen === 'number' && Number.isInteger(p.seen) ? Math.min(LAST_STAGE, Math.max(0, p.seen)) : 0;
    return { seen, ...(isDayKey(p?.visit) && { visit: p.visit }), ...(isDayKey(p?.welcome) && { welcome: p.welcome }) };
  } catch {
    return { seen: 0 };
  }
}
