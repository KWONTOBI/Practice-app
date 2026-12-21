// 오디오 인터페이스처럼 입력이 2개(채널 2개) 이상이면, 소리가 실제로 들어오는 쪽을 골라 씀.
// 예: 기타를 인터페이스 2번 입력에 꽂으면 1번은 조용함 → 2번을 자동으로 고름.
import { rms } from '../audio/dsp.ts';

const SMOOTH = 0.25; // 채널 크기를 부드럽게 따라가는 정도
const SWITCH_RATIO = 2; // 다른 채널이 지금 채널보다 2배(6dB) 넘게 커야 바꿈 (왔다 갔다 방지)
const MIN_LEVEL = 0.001;

export function createChannelPicker() {
  let levels: number[] = [];
  let chosen = 0;
  return {
    /** 채널이 번갈아 들어있는 소리(interleaved)에서 고른 채널 하나만 꺼냄 */
    pick(data: Float32Array, channels: number): Float32Array {
      if (channels <= 1) return data;
      const frames = Math.floor(data.length / channels);
      const split: Float32Array[] = [];
      for (let c = 0; c < channels; c++) {
        const ch = new Float32Array(frames);
        for (let i = 0; i < frames; i++) ch[i] = data[i * channels + c];
        split.push(ch);
        const level = rms(ch);
        levels[c] = levels[c] === undefined ? level : levels[c] + (level - levels[c]) * SMOOTH;
      }
      if (chosen >= channels) chosen = 0;
      for (let c = 0; c < channels; c++) {
        if (c !== chosen && levels[c] > MIN_LEVEL && levels[c] > levels[chosen] * SWITCH_RATIO) chosen = c;
      }
      return split[chosen];
    },
    get channel() { return chosen; },
    reset() { levels = []; chosen = 0; },
  };
}

/** 소리 크기를 0~1 막대 길이로 (−60dB=0, 0dB=1) */
export function levelBar(level: number): number {
  if (level <= 0) return 0;
  const db = 20 * Math.log10(level);
  return Math.max(0, Math.min(1, (db + 60) / 60));
}
