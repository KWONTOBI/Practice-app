// 노래 연습 플레이어 계산: 속도(%), 구간 반복(A-B), 박자(BPM) 찾기.

export const RATE_MIN = 50; // %
export const RATE_MAX = 150;
export const clampRate = (p: number) => (Number.isFinite(p) ? Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(p))) : 100);

// ───────── 구간 반복 ─────────
export type ABLoop = { a: number | null; b: number | null; on: boolean };
export const EMPTY_LOOP: ABLoop = { a: null, b: null, on: false };
const MIN_LOOP = 0.3; // 초. 너무 짧은 구간은 막음

/** A 지점 찍기. 이미 있는 B보다 뒤면 B를 지움 */
export function setLoopA(loop: ABLoop, t: number): ABLoop {
  const a = Math.max(0, t);
  if (loop.b !== null && loop.b - a < MIN_LOOP) return { a, b: null, on: false };
  return { ...loop, a };
}

/** B 지점 찍기. A가 없으면 처음(0)을 A로. A보다 앞이면 둘을 바꿈. B를 찍으면 반복 자동 켜기 */
export function setLoopB(loop: ABLoop, t: number): ABLoop {
  const a = loop.a ?? 0;
  const [lo, hi] = t >= a ? [a, t] : [t, a];
  if (hi - lo < MIN_LOOP) return loop;
  return { a: lo, b: hi, on: true };
}

/** 구간 끝을 살짝 앞뒤로 (±초) */
export function nudgeLoop(loop: ABLoop, which: 'a' | 'b', delta: number, duration: number): ABLoop {
  if (loop.a === null || loop.b === null) return loop;
  const max = duration > 0 ? duration : Infinity;
  if (which === 'a') return { ...loop, a: Math.min(loop.b - MIN_LOOP, Math.max(0, loop.a + delta)) };
  return { ...loop, b: Math.min(max, Math.max(loop.a + MIN_LOOP, loop.b + delta)) };
}

/** 지금 위치가 B를 넘었으면 돌아갈 곳(A), 아니면 null */
export function loopJumpTarget(loop: ABLoop, t: number): number | null {
  if (!loop.on || loop.a === null || loop.b === null) return null;
  return t >= loop.b || t < loop.a - 0.5 ? loop.a : null;
}

export const fmtTime = (sec: number) => {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
};
export const fmtTimeFine = (sec: number) => `${fmtTime(sec)}.${Math.floor(((sec % 1) + 1) % 1 * 10)}`;

// ───────── 박자(BPM) ─────────
// 자동 박자 찾기는 아이폰에서 잘 안 맞아서 2026-12-21에 뺐음 → 노래에 맞춰 👆 톡톡 두드리는 탭 템포로 대신함.
/** 지금 속도에서 두드려 잰 BPM → 원래 곡 BPM (소수점 하나) */
export const bpmAtOriginal = (tappedBpm: number, ratePercent: number) => Math.round((tappedBpm * 1000) / ratePercent) / 10;
/** 곡 BPM × 재생 속도 = 지금 들리는 BPM (메트로놈에 맞출 값) */
export const bpmAtRate = (bpm: number, ratePercent: number) => Math.round((bpm * ratePercent) / 100);
