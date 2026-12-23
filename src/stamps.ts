// 숨은 도장: 도장을 처음 찍을 때 아주 가끔 비둘기 대신 다른 동물이 나옴. 테스트: node src/goals.test.ts
// 뽑은 도장은 목표에 저장해서, 도장을 지웠다 다시 찍어도 바뀌지 않음 (다시 뽑기 방지)
export const RARE_STAMPS = [
  { kind: 'monster', odds: 50 }, // 50번에 1번 (직접 그린 괴수. 고지라는 상표·저작권이 있어 그대로 쓰지 않음)
  { kind: 'badger', odds: 80 }, // 80번에 1번 (벌꿀오소리)
] as const;
export type RareStamp = (typeof RARE_STAMPS)[number]['kind'];
export type StampKind = 'dove' | RareStamp;

/** r: 0 이상 1 미만의 무작위 수 */
export function pickStamp(r: number): StampKind {
  let from = 0;
  for (const { kind, odds } of RARE_STAMPS) {
    from += 1 / odds;
    if (r < from) return kind;
  }
  return 'dove';
}

/** 도장을 처음 찍는 순간 한 번 뽑기 */
export const rollStamp = () => pickStamp(Math.random());

export const isStampKind = (v: unknown): v is StampKind => v === 'dove' || RARE_STAMPS.some((s) => s.kind === v);
