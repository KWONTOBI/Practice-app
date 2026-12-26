// 🎧 웹·윈도우: 플레이어에서 나오는 노래를 갈라 받아 녹음에 바로 섞기 (듣는 소리는 그대로 둠)
// captureStream(): 음량 노브와 상관없이 제 크기로, 느리게 틀면 느려진 그대로 받음. 크롬·엣지·윈도우 앱만 됨 (사파리·파이어폭스 X)
import { backingGain } from './backing';
import { backingSettings, backingSong, onBacking } from './backingStore';

type Capturable = HTMLMediaElement & { captureStream?: () => MediaStream };

export const TAP_SUPPORTED = typeof HTMLMediaElement !== 'undefined' && 'captureStream' in HTMLMediaElement.prototype;

// 재생기 하나에 갈래 하나만 (두 번 가르면 먼저 것이 조용해질 수 있음)
const streams = new WeakMap<HTMLMediaElement, MediaStream>();
function streamOf(el: Capturable): MediaStream | null {
  let s = streams.get(el) ?? null;
  if (!s && el.captureStream) {
    try {
      s = el.captureStream();
      streams.set(el, s);
    } catch {
      return null;
    }
  }
  return s;
}
/** expo-audio 웹 재생기가 쓰는 <audio> (노래를 바꾸면 새것으로 바뀜) */
const mediaOf = () => (backingSong()?.player as unknown as { media?: Capturable } | undefined)?.media ?? null;

export type BackingTap = { out: AudioNode; setLag: (sec: number) => void; close: () => void };

/** 지금 플레이어의 노래를 ctx로 가져옴. 녹음 중에 노래를 바꾸거나 다시 틀어도 따라감 */
export function tapBacking(ctx: AudioContext): BackingTap {
  const gain = ctx.createGain();
  const lag = ctx.createDelay(2);
  gain.connect(lag);
  let el: Capturable | null = null;
  let stream: MediaStream | null = null;
  let node: MediaStreamAudioSourceNode | null = null;
  const hook = () => {
    node?.disconnect();
    node = null;
    // 틀기 전에는 갈래에 소리가 없음 → 생기면(addtrack) 그때 다시 이음
    if (!stream?.getAudioTracks().length) return;
    node = ctx.createMediaStreamSource(stream);
    node.connect(gain);
  };
  const unhook = () => {
    stream?.removeEventListener('addtrack', hook);
    node?.disconnect();
    node = null;
  };
  const follow = () => {
    const s = backingSettings();
    gain.gain.setTargetAtTime(s.on ? backingGain(s) : 0, ctx.currentTime, 0.02);
    const now = mediaOf();
    if (now === el) return;
    unhook();
    el = now;
    stream = el ? streamOf(el) : null;
    stream?.addEventListener('addtrack', hook);
    hook();
  };
  const off = onBacking(follow);
  follow();
  return {
    out: lag,
    setLag: (sec) => lag.delayTime.setValueAtTime(Math.min(2, Math.max(0, sec)), ctx.currentTime),
    close: () => {
      off();
      unhook();
      gain.disconnect();
      lag.disconnect();
    },
  };
}
