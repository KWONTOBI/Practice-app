// 마이크 소리에서 음 높이 찾기.
// 1) 한 음씩(크로매틱·한 줄씩): YIN 방식 — 파형이 얼마 만에 반복되는지(주기)를 찾아 주파수로 바꿈.
// 2) 폴리(한 번에): 모든 줄을 한꺼번에 치면, 주파수 그림(스펙트럼)에서 줄마다 예상 음 근처의 봉우리를 찾음.
import { centsBetween } from './notes.ts';
import { decimate, fft, magnitudeSpectrum, nextPow2, rms } from '../audio/dsp.ts';

export const SILENCE_RMS = 0.0015; // 이보다 작으면 "조용함" (작게 친 기타·멀리 있는 폰도 잡히게 낮춤)

export type PitchResult = { freq: number; clarity: number };

/**
 * tau칸 밀었을 때 얼마나 다른지: d(tau) = Σ(x[i] - x[i+tau])²  (0이면 똑같이 반복)
 * 하나씩 빼면 낮은 음까지 볼 때 300만 번 계산 → FFT로 한꺼번에 해서 같은 답을 훨씬 빨리 냄 (폰 배터리·버벅임)
 */
function difference(x: ArrayLike<number>, tauMax: number): Float64Array {
  const w = x.length - tauMax;
  const n = nextPow2(x.length);
  // 앞 w개(a)와 전체(b)를 실수·허수 칸에 나눠 담아 FFT 한 번으로 둘 다 구함
  const re = new Float64Array(n);
  const im = new Float64Array(n);
  for (let i = 0; i < x.length; i++) { if (i < w) re[i] = x[i]; im[i] = x[i]; }
  fft(re, im);
  const cr = new Float64Array(n);
  const ci = new Float64Array(n);
  for (let k = 0; k < n; k++) {
    const j = (n - k) & (n - 1);
    const ar = (re[k] + re[j]) / 2;
    const ai = (im[k] - im[j]) / 2;
    const br = (im[k] + im[j]) / 2;
    const bi = (re[j] - re[k]) / 2;
    cr[k] = ar * br + ai * bi; // 켤레(a) × b. 역변환 대신 순변환을 쓰려고 허수 부호를 뒤집어 둠
    ci[k] = -(ar * bi - ai * br);
  }
  fft(cr, ci);
  const d = new Float64Array(tauMax + 1);
  let head = 0;
  for (let i = 0; i < w; i++) head += x[i] * x[i];
  let moved = head;
  for (let tau = 1; tau <= tauMax; tau++) {
    moved += x[tau + w - 1] * x[tau + w - 1] - x[tau - 1] * x[tau - 1];
    d[tau] = Math.max(0, head + moved - (2 * cr[tau]) / n);
  }
  return d;
}

/** YIN 음 높이 찾기. clarity는 0~1 (1에 가까울수록 깨끗한 음) */
export function detectPitch(buf: ArrayLike<number>, sampleRate: number, minFreq = 25, maxFreq = 1500): PitchResult | null {
  if (rms(buf) < SILENCE_RMS) return null;
  const tauMin = Math.max(2, Math.floor(sampleRate / maxFreq));
  const tauMax = Math.min(Math.floor(buf.length / 2), Math.ceil(sampleRate / minFreq));
  if (tauMax <= tauMin + 2) return null;
  const d = difference(buf, tauMax);
  // 누적 평균으로 나눠서 정규화 (작을수록 "여기서 반복된다")
  const cmnd = new Float64Array(tauMax + 1);
  cmnd[0] = 1;
  let running = 0;
  for (let tau = 1; tau <= tauMax; tau++) {
    running += d[tau];
    cmnd[tau] = running > 0 ? (d[tau] * tau) / running : 1;
  }
  const THRESHOLD = 0.15;
  let tau = -1;
  for (let t = tauMin; t <= tauMax; t++) {
    if (cmnd[t] < THRESHOLD) {
      while (t + 1 <= tauMax && cmnd[t + 1] < cmnd[t]) t++;
      tau = t;
      break;
    }
  }
  if (tau < 0) {
    // 기준 아래가 없으면 가장 낮은 곳 (확실하지 않은 음)
    let best = tauMin;
    for (let t = tauMin; t <= tauMax; t++) if (cmnd[t] < cmnd[best]) best = t;
    if (cmnd[best] > 0.35) return null;
    tau = best;
  }
  // 찾는 범위의 맨 끝이면 진짜 바닥이 아니라 "더 낮은 음으로 내려가던 중" → 믿지 않음
  if (tau >= tauMax) return null;
  // 포물선 보간으로 소수점 주기
  let betterTau = tau;
  if (tau > 1 && tau < tauMax) {
    const a = cmnd[tau - 1];
    const b = cmnd[tau];
    const c = cmnd[tau + 1];
    const denom = a + c - 2 * b;
    if (denom !== 0) betterTau = tau + (a - c) / (2 * denom);
  }
  const freq = sampleRate / betterTau;
  if (freq < minFreq || freq > maxFreq) return null;
  return { freq, clarity: Math.max(0, Math.min(1, 1 - cmnd[tau])) };
}

/** detectNote에 넘길 소리 길이 (튜너가 이만큼 모이면 분석) */
export const noteSamples = (sampleRate: number) => 4096 * noteFactor(sampleRate);
const noteFactor = (sampleRate: number) => Math.max(1, Math.round(sampleRate / 24000)); // 약 24kHz로 줄여서 분석
const HIGH_HZ = 500; // 이보다 높은 음은 원래 소리로 한 번 더 정밀하게

/**
 * 한 음 찾기: 5현 베이스 B0(31Hz)부터 피아노 맨 끝 C8(4186Hz)까지.
 * 먼저 최근 0.08초로 빨리 보고, 아주 낮거나 흐린 소리만 0.17초로 길게 봄.
 */
export function detectNote(raw: Float32Array, sampleRate: number): PitchResult | null {
  const factor = noteFactor(sampleRate);
  const x = decimate(raw, factor);
  const rate = sampleRate / factor;
  let r = detectPitch(x.subarray(Math.max(0, x.length - 2048)), rate, 45, 2000);
  if (!r || r.clarity < 0.85) r = detectPitch(x, rate, 25, 2000) ?? r;
  if (r && r.freq < HIGH_HZ) return r;
  // 높은 음은 한 주기가 몇 칸뿐이라 줄인 소리로는 최대 20센트까지 틀림 → 줄이지 않은 소리로 다시
  const high = detectPitch(raw.subarray(Math.max(0, raw.length - 2048)), sampleRate, HIGH_HZ * 0.8, 5000);
  return high ? { ...high, freq: refineHigh(raw, sampleRate, high.freq) } : r;
}

/** 주기 하나 대신 2·4·8·16주기 뒤를 재서 나눔 → 그만큼 더 정밀 (C8도 1센트 안) */
function refineHigh(x: Float32Array, sampleRate: number, freq: number): number {
  const w = 1024;
  const start = Math.max(0, x.length - 2048); // 최근 소리
  const maxLag = Math.min(x.length - start - w - 2, 1000);
  const dAt = (lag: number) => {
    let sum = 0;
    for (let i = start; i < start + w; i++) { const v = x[i] - x[i + lag]; sum += v * v; }
    return sum;
  };
  const lowest = (from: number, reach: number) => {
    let at = -1;
    let min = Infinity;
    for (let t = Math.max(2, Math.floor(from - reach)); t <= Math.ceil(from + reach); t++) {
      const v = dAt(t);
      if (v < min) { min = v; at = t; }
    }
    const a = dAt(at - 1);
    const c = dAt(at + 1);
    const denom = a + c - 2 * min;
    return denom > 0 ? at + Math.max(-1, Math.min(1, (a - c) / (2 * denom))) : at;
  };
  let period = sampleRate / freq;
  for (let k = 1; k <= 16 && k * period * 1.2 < maxLag; k *= 2) period = lowest(k * period, Math.max(1.5, period * (k === 1 ? 0.06 : 0.2))) / k;
  return sampleRate / period;
}

export type PolyString = {
  /** 이 줄의 목표 주파수 */
  target: number;
  /** 들린 주파수 (안 들리면 null) */
  freq: number | null;
  /** 목표에서 몇 센트 벗어났는지 (+높음 / -낮음) */
  cents: number | null;
  /** ±60센트 밖이라 정확히 못 잰 경우 */
  far: boolean;
};

const SEARCH_CENTS = 60;
const HARMONIC_WEIGHTS = [1, 0.8, 0.6, 0.45];

/**
 * 폴리 튜닝: 모든 줄을 한 번에 쳤을 때 줄마다 음 높이 재기.
 * 각 줄의 목표 주파수 ±60센트 안에서 "기본음 + 배음 3개"가 가장 크게 울리는 곳을 찾음.
 * samples는 1초 이상(12kHz 기준 12000개 이상)이어야 낮은 줄도 정확함.
 */
export function analyzePoly(samples: ArrayLike<number>, sampleRate: number, targets: number[]): PolyString[] {
  const empty = targets.map((target) => ({ target, freq: null, cents: null, far: false }));
  if (rms(samples) < SILENCE_RMS) return empty;
  const size = nextPow2(samples.length) * 2;
  const mag = magnitudeSpectrum(samples, size);
  const binHz = sampleRate / size;
  const nyq = sampleRate / 2;
  const magAt = (f: number) => {
    const x = f / binHz;
    const i = Math.floor(x);
    if (i < 0 || i + 1 >= mag.length) return 0;
    const fr = x - i;
    return mag[i] * (1 - fr) + mag[i + 1] * fr;
  };
  const score = (f: number) => {
    let s = 0;
    HARMONIC_WEIGHTS.forEach((w, k) => {
      if ((k + 1) * f < nyq * 0.9) s += w * magAt((k + 1) * f);
    });
    return s;
  };

  const found = targets.map((target) => {
    let bestC = 0;
    let best = -1;
    const scores: number[] = [];
    for (let c = -SEARCH_CENTS; c <= SEARCH_CENTS; c++) {
      const v = score(target * 2 ** (c / 1200));
      scores.push(v);
      if (v > best) { best = v; bestC = c; }
    }
    // 포물선 보간으로 1센트보다 더 정밀하게
    const i = bestC + SEARCH_CENTS;
    let cents = bestC;
    if (i > 0 && i < scores.length - 1) {
      const a = scores[i - 1];
      const b = scores[i];
      const c = scores[i + 1];
      const denom = a + c - 2 * b;
      if (denom !== 0) cents = bestC + (a - c) / (2 * denom);
    }
    const fundamental = magAt(target * 2 ** (cents / 1200));
    return { target, fundamental, cents, far: Math.abs(bestC) >= SEARCH_CENTS - 1 };
  });

  // 기본음이 너무 약한 줄은 "안 들림"으로 (가장 센 줄 기본음의 12% 미만).
  // 배음만 겹쳐서 울리는 줄(예: 안 친 G줄)을 걸러냄. 단, 다른 줄 배음과 음이 똑같은 줄(E2의 4배음 = E4)은 구별 불가.
  const loudest = Math.max(...found.map((f) => f.fundamental), 0);
  return found.map(({ target, fundamental, cents, far }) => {
    if (loudest <= 0 || fundamental < loudest * 0.12) return { target, freq: null, cents: null, far: false };
    const freq = target * 2 ** (cents / 1200);
    return { target, freq, cents: centsBetween(freq, target), far };
  });
}

// ───────── 음 높이 안정화 (한 음씩) ─────────
// 진짜 기타는 칠 때마다 소리가 지저분해서 한 번씩 엉뚱한 값(옥타브 실수 등)이 나옴.
// 최근 값 몇 개의 가운데 값을 보여주고, 갑자기 튀는 값은 한 번 더 확인한 뒤에만 믿음.
export const NEW_NOTE_CLARITY = 0.8; // 새 음은 이 정도로 깨끗해야 믿음
export const KEEP_NOTE_CLARITY = 0.6; // 이미 울리던 음과 같으면 조금 지저분해도 믿음
const SAME_CENTS = 35;
const GAP_MS = 600; // 이만큼 조용하면 새 음으로 봄

export function createPitchSmoother(keep = 5) {
  let recent: number[] = [];
  let pending: number | null = null;
  let lastAt = -Infinity;
  let jump = 0; // 옥타브가 튄 방향 (1 위, -1 아래)
  let jumps = 0; // 같은 쪽으로 이어서 튄 횟수
  const mid = () => {
    const s = [...recent].sort((a, b) => a - b);
    return s[s.length >> 1];
  };
  return {
    /**
     * 새 측정값을 넣으면 화면에 보여줄 주파수(또는 아직 못 믿으면 null).
     * octaveAfter: 옥타브가 이만큼 이어서 다르면 실수가 아니라 진짜 옥타브를 바꿔 친 것으로 봄 (크로매틱)
     */
    push(r: PitchResult | null, now: number, octaveAfter = Infinity): number | null {
      if (!r) return null;
      if (now - lastAt > GAP_MS) { recent = []; pending = null; jump = 0; jumps = 0; }
      let f = r.freq;
      const cur = recent.length ? mid() : null;
      // 옥타브 실수(2배·절반)는 지금 울리는 옥타브로 접어 줌
      if (cur !== null && recent.length >= 3) {
        const c = centsBetween(f, cur);
        const dir = Math.abs(c - 1200) < 50 ? 1 : Math.abs(c + 1200) < 50 ? -1 : 0;
        jumps = dir === 0 ? 0 : dir === jump ? jumps + 1 : 1;
        jump = dir;
        if (dir !== 0 && jumps < octaveAfter) f = dir > 0 ? f / 2 : f * 2;
      }
      const same = cur !== null && Math.abs(centsBetween(f, cur)) < SAME_CENTS;
      if (r.clarity < (same ? KEEP_NOTE_CLARITY : NEW_NOTE_CLARITY)) return null;
      lastAt = now;
      if (cur === null || same) {
        pending = null;
        recent = [...recent, f].slice(-keep);
        return mid();
      }
      // 다른 음: 바로 다음 값도 같으면 음이 바뀐 것, 아니면 한 번 튄 것
      if (pending !== null && Math.abs(centsBetween(f, pending)) < SAME_CENTS) {
        recent = [pending, f];
        pending = null;
        return mid();
      }
      pending = f;
      return cur;
    },
    reset() { recent = []; pending = null; lastAt = -Infinity; jump = 0; jumps = 0; },
  };
}
