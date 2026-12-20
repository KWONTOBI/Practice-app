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

// ───────── 박자(BPM) 찾기 ─────────
// 소리 크기의 "갑자기 커지는 순간"(드럼·피킹)들이 몇 초 간격으로 반복되는지 찾음.
export const ENV_RATE = 200; // 초당 200칸짜리 소리 크기 그래프
export const BPM_MIN_DETECT = 60;
export const BPM_MAX_DETECT = 200;

/** 연속된 소리 샘플 → 소리 크기 그래프(초당 ENV_RATE칸) */
export function energyEnvelope(samples: ArrayLike<number>, sampleRate: number): Float32Array {
  const hop = sampleRate / ENV_RATE;
  const n = Math.floor(samples.length / hop);
  const env = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const s0 = Math.floor(i * hop);
    const s1 = Math.floor((i + 1) * hop);
    let e = 0;
    for (let k = s0; k < s1; k++) e += samples[k] * samples[k];
    env[i] = e / Math.max(1, s1 - s0);
  }
  return env;
}

/**
 * 재생하면서 들어오는 소리 조각(시각 + 샘플들)을 모아서 소리 크기 그래프로 만듦.
 * 조각마다 샘플 속도를 모르므로 "다음 조각 시각까지"에 고르게 펼쳐 놓음.
 */
export function createEnvelopeCollector() {
  const chunks: { t: number; energies: number[] }[] = [];
  const SUB = 256;
  return {
    push(frames: ArrayLike<number>, timestamp: number) {
      if (!Number.isFinite(timestamp) || frames.length === 0) return;
      const last = chunks[chunks.length - 1];
      if (last && timestamp <= last.t) return; // 되감기·중복 조각은 버림
      const energies: number[] = [];
      for (let s = 0; s < frames.length; s += SUB) {
        let e = 0;
        const end = Math.min(frames.length, s + SUB);
        for (let k = s; k < end; k++) e += frames[k] * frames[k];
        energies.push(e / (end - s));
      }
      chunks.push({ t: timestamp, energies });
    },
    seconds() {
      return chunks.length > 1 ? chunks[chunks.length - 1].t - chunks[0].t : 0;
    },
    envelope(): Float32Array {
      if (chunks.length < 2) return new Float32Array(0);
      const t0 = chunks[0].t;
      const n = Math.floor((chunks[chunks.length - 1].t - t0) * ENV_RATE);
      const sum = new Float32Array(n);
      const cnt = new Float32Array(n);
      for (let c = 0; c < chunks.length - 1; c++) {
        const { t, energies } = chunks[c];
        const span = chunks[c + 1].t - t;
        if (span <= 0 || span > 1) continue; // 끊김(일시정지 등)은 건너뜀
        energies.forEach((e, j) => {
          const idx = Math.floor((t - t0 + (j / energies.length) * span) * ENV_RATE);
          if (idx >= 0 && idx < n) { sum[idx] += e; cnt[idx]++; }
        });
      }
      // 빈 칸은 앞 칸 값으로 채움
      let prev = 0;
      for (let i = 0; i < n; i++) {
        if (cnt[i] > 0) prev = sum[i] / cnt[i];
        sum[i] = prev;
      }
      return sum;
    },
  };
}

const COMMON_RATES = [8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000, 88200, 96000];
/** 대충 잰 샘플 속도를 흔한 값(44100, 48000 등)에 붙임. 4% 넘게 차이 나면 잰 값 그대로 */
export function snapSampleRate(measured: number): number {
  if (!(measured > 0)) return 0;
  let best = measured;
  let bestDiff = 0.04;
  for (const r of COMMON_RATES) {
    const d = Math.abs(measured / r - 1);
    if (d < bestDiff) { bestDiff = d; best = r; }
  }
  return best;
}

/**
 * 아이폰용: 소리 조각에 시각 정보가 없어서(항상 0) "몇 개의 소리 알갱이를 받았나"로 시간을 계산.
 * 조각들은 끊김 없이 이어진다고 보고, 샘플 속도는 (받은 알갱이 수 ÷ 걸린 시간)으로 잰 뒤 흔한 값에 맞춤.
 */
export function createStreamCollector() {
  const SUB = 128;
  const energies: number[] = []; // 알갱이 128개마다 소리 크기 하나
  let acc = 0;
  let accN = 0;
  let frames = 0; // 첫 조각을 뺀 알갱이 수 (속도 재기용)
  let total = 0;
  let t0 = -1;
  let t1 = -1;
  return {
    /** now: 조각을 받은 시각(밀리초) */
    push(chunk: ArrayLike<number>, now: number) {
      if (chunk.length === 0) return;
      if (t0 < 0) t0 = now;
      else frames += chunk.length;
      t1 = now;
      total += chunk.length;
      for (let i = 0; i < chunk.length; i++) {
        acc += chunk[i] * chunk[i];
        if (++accN === SUB) { energies.push(acc / SUB); acc = 0; accN = 0; }
      }
    },
    sampleRate(): number {
      const sec = (t1 - t0) / 1000;
      return sec >= 1 ? snapSampleRate(frames / sec) : 0;
    },
    seconds(): number {
      const sr = this.sampleRate();
      return sr > 0 ? total / sr : 0;
    },
    envelope(): Float32Array {
      const sr = this.sampleRate();
      if (!sr || energies.length < 2) return new Float32Array(0);
      const per = sr / SUB; // 초당 소리 크기 개수
      const n = Math.floor((energies.length / per) * ENV_RATE);
      const sum = new Float32Array(n);
      const cnt = new Float32Array(n);
      energies.forEach((e, j) => {
        const idx = Math.floor((j / per) * ENV_RATE);
        if (idx < n) { sum[idx] += e; cnt[idx]++; }
      });
      let prev = 0;
      for (let i = 0; i < n; i++) {
        if (cnt[i] > 0) prev = sum[i] / cnt[i];
        sum[i] = prev;
      }
      return sum;
    },
  };
}

/** 소리 크기 그래프 → BPM. 확신도(confidence 0~1)가 낮으면 박자가 뚜렷하지 않은 곡 */
export function detectBpm(env: ArrayLike<number>, rate = ENV_RATE): { bpm: number; confidence: number } | null {
  if (env.length < rate * 4) return null; // 최소 4초
  // 1) 로그 크기의 증가분만 남기기 = "소리가 갑자기 커지는 정도"
  const onset = new Float64Array(env.length);
  let prev = Math.log(1e-9 + env[0]);
  for (let i = 1; i < env.length; i++) {
    const cur = Math.log(1e-9 + env[i]);
    onset[i] = Math.max(0, cur - prev);
    prev = cur;
  }
  // 2) 평균 빼기
  const mean = onset.reduce((a, b) => a + b, 0) / onset.length;
  for (let i = 0; i < onset.length; i++) onset[i] -= mean;
  // 3) 자기상관: 몇 칸 뒤에 비슷한 모양이 반복되는지
  const lagMin = Math.floor((60 / BPM_MAX_DETECT) * rate);
  const lagMax = Math.ceil((60 / BPM_MIN_DETECT) * rate);
  const ac = (lag: number) => {
    let s = 0;
    for (let i = 0; i + lag < onset.length; i++) s += onset[i] * onset[i + lag];
    return s / (onset.length - lag);
  };
  const acs = new Float64Array(lagMax * 2 + 2);
  for (let lag = 1; lag < acs.length && lag < onset.length; lag++) acs[lag] = ac(lag);
  const zero = ac(0);
  if (zero <= 0) return null;
  // 4) 배수 박자도 함께 맞는 간격에 점수 + 사람이 흔히 느끼는 120BPM 근처를 약간 선호(두 배·절반 실수 줄이기)
  let bestLag = -1;
  let best = -Infinity;
  const scoreOf = (lag: number) => {
    const bpm = (60 * rate) / lag;
    const prefer = Math.exp(-0.5 * (Math.log2(bpm / 120) / 0.9) ** 2);
    const two = 2 * lag < acs.length ? acs[2 * lag] : 0;
    return (acs[lag] + 0.5 * two) * (0.6 + 0.4 * prefer);
  };
  for (let lag = lagMin; lag <= lagMax; lag++) {
    const v = scoreOf(lag);
    if (v > best) { best = v; bestLag = lag; }
  }
  if (bestLag < 0 || acs[bestLag] <= 0) return null;
  // 5) 포물선 보간으로 소수점 간격 → 소수점 BPM
  let lag = bestLag;
  const a = acs[bestLag - 1];
  const b = acs[bestLag];
  const c = acs[bestLag + 1];
  const denom = a + c - 2 * b;
  if (denom < 0) lag = bestLag + (a - c) / (2 * denom);
  const bpm = (60 * rate) / lag;
  return { bpm: Math.round(bpm * 10) / 10, confidence: Math.max(0, Math.min(1, acs[bestLag] / zero)) };
}

/** 곡 BPM × 재생 속도 = 지금 들리는 BPM (메트로놈에 맞출 값) */
export const bpmAtRate = (bpm: number, ratePercent: number) => Math.round((bpm * ratePercent) / 100);
