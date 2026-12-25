// 음량 노브 계산: 0~1 (5%씩). 테스트: node src/player.test.ts
export const VOLUME_STEP = 0.05;
export const PLAYER_VOLUME_KEY = 'practice-app/player/volume/v1';
export const LISTEN_VOLUME_KEY = 'practice-app/listen/volume/v1'; // 녹음 듣기

/** 노브 자리: 0~1 사이, 한 칸(step)에 맞추기 */
export const snapKnob = (v: number, step: number) => Math.round(Math.min(1, Math.max(0, v)) / step) / Math.round(1 / step);
/** 0~1 사이, 5% 칸에 맞추기. 숫자가 아니면 최대(지금까지와 같은 크기) */
export const cleanVolume = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? snapKnob(v, VOLUME_STEP) : 1);

/** 노브 → 실제 소리 크기. 귀에는 제곱으로 줄여야 고르게 작아지는 것처럼 들림 */
export const volumeGain = (v: number) => cleanVolume(v) ** 2;

export function parseVolume(raw: string | null): number {
  try {
    return cleanVolume(raw ? JSON.parse(raw) : null);
  } catch {
    return 1;
  }
}
