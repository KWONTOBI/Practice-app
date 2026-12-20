// 소리 계산 기본 도구: FFT(소리를 주파수별로 나누기), 줄이기(다운샘플), 창 함수, WAV 파일 만들기.
// 외부 라이브러리 없이 순수 TypeScript라서 node로 바로 테스트할 수 있음.

export const nextPow2 = (n: number) => 2 ** Math.ceil(Math.log2(Math.max(1, n)));

/** 제자리(in-place) 고속 푸리에 변환. re/im 길이는 2의 거듭제곱이어야 함 */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    const half = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < half; k++) {
        const a = i + k;
        const b = a + half;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/** 한 칸 크기 (zero-padding 포함) 진폭 스펙트럼. 앞쪽 절반만 돌려줌 */
export function magnitudeSpectrum(samples: ArrayLike<number>, size = nextPow2(samples.length) * 2): Float64Array {
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const n = Math.min(samples.length, size);
  for (let i = 0; i < n; i++) re[i] = samples[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1))); // Hann 창
  fft(re, im);
  const mag = new Float64Array(size / 2);
  for (let i = 0; i < mag.length; i++) mag[i] = Math.hypot(re[i], im[i]);
  return mag;
}

/** factor개씩 평균 내서 샘플 수를 줄임 (높은 소리는 살짝 깎임 → 튜너엔 충분) */
export function decimate(samples: ArrayLike<number>, factor: number): Float32Array {
  const f = Math.max(1, Math.floor(factor));
  const out = new Float32Array(Math.floor(samples.length / f));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let k = 0; k < f; k++) sum += samples[i * f + k];
    out[i] = sum / f;
  }
  return out;
}

export function rms(samples: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < samples.length; i++) s += samples[i] * samples[i];
  return samples.length ? Math.sqrt(s / samples.length) : 0;
}

/** -1~1 소리 → 16비트 모노 WAV 파일 바이트 */
export function encodeWav(samples: ArrayLike<number>, sampleRate: number): Uint8Array {
  const n = samples.length;
  const buf = new ArrayBuffer(44 + n * 2);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true); v.setUint32(28, sampleRate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const x = Math.max(-1, Math.min(1, samples[i]));
    v.setInt16(44 + i * 2, Math.round(x * 32767), true);
  }
  return new Uint8Array(buf);
}

/** 테스트용 재현 가능한 난수 (같은 seed면 같은 소리) */
export function seededRandom(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** 최근 소리만 담아두는 고리 모양 저장통 (마이크 소리가 계속 들어와도 메모리가 늘지 않음) */
export function createRing(capacity: number) {
  const buf = new Float32Array(capacity);
  let write = 0;
  let filled = 0;
  return {
    push(samples: ArrayLike<number>) {
      for (let i = 0; i < samples.length; i++) {
        buf[write] = samples[i];
        write = (write + 1) % capacity;
      }
      filled = Math.min(capacity, filled + samples.length);
    },
    get size() { return filled; },
    /** 가장 최근 n개 (오래된 것 → 최근 순서) */
    latest(n: number): Float32Array {
      const k = Math.min(n, filled);
      const out = new Float32Array(k);
      const start = (write - k + capacity) % capacity;
      for (let i = 0; i < k; i++) out[i] = buf[(start + i) % capacity];
      return out;
    },
    clear() { write = 0; filled = 0; },
  };
}

/** 기타 줄을 튕긴 것 같은 기준음 (배음 + 서서히 작아짐) */
export function synthPluck(freq: number, sampleRate: number, seconds = 3): Float32Array {
  // 폰 스피커는 400Hz 아래 낮은 소리를 거의 못 냄 → 진짜 기타처럼 높은 배음을 넉넉히 넣어야 들림.
  // (기본음이 안 나와도 배음들 덕분에 귀는 같은 음 높이로 느낌)
  const out = new Float32Array(Math.floor(sampleRate * seconds));
  const maxH = Math.min(30, Math.floor(Math.min(6000, sampleRate / 2.2) / freq));
  for (let h = 1; h <= maxH; h++) {
    const amp = 1 / h ** 0.6;
    const decay = 0.7 + h * 0.25; // 높은 배음일수록 빨리 사라짐
    const w = 2 * Math.PI * freq * h / sampleRate;
    for (let i = 0; i < out.length; i++) out[i] += Math.sin(w * i) * amp * Math.exp(-(i / sampleRate) * decay);
  }
  let peak = 0;
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]));
  const gain = peak > 0 ? 0.85 / peak : 0;
  for (let i = 0; i < out.length; i++) out[i] *= gain * Math.min(1, i / (sampleRate * 0.003));
  return out;
}
