// 마이크 소리를 실시간으로 받기 (웹 브라우저용). expo-audio의 실시간 마이크 기능은 웹을 지원하지 않아 직접 만듦.
import { useCallback, useEffect, useRef, useState } from 'react';

export type MicListener = (samples: Float32Array, sampleRate: number) => void;
export type MicStartResult = 'ok' | 'denied' | 'error';

type Live = { ctx: AudioContext; media: MediaStream; node: ScriptProcessorNode };

export function useMic(onSamples: MicListener) {
  const [listening, setListening] = useState(false);
  const live = useRef<Live | null>(null);
  const cb = useRef(onSamples);
  useEffect(() => { cb.current = onSamples; });

  const stop = useCallback(() => {
    const l = live.current;
    live.current = null;
    if (l) {
      l.node.disconnect();
      l.media.getTracks().forEach((t) => t.stop());
      l.ctx.close().catch(() => {});
    }
    setListening(false);
  }, []);

  const start = useCallback(async (): Promise<MicStartResult> => {
    if (live.current) return 'ok';
    try {
      // 튜너엔 소리 보정(잡음 제거·자동 음량)이 오히려 방해라서 끔
      const media = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(media);
      const node = ctx.createScriptProcessor(2048, 1, 1);
      node.onaudioprocess = (e) => cb.current(new Float32Array(e.inputBuffer.getChannelData(0)), ctx.sampleRate);
      src.connect(node);
      node.connect(ctx.destination); // 연결해야 처리가 돎 (출력은 무음)
      live.current = { ctx, media, node };
      setListening(true);
      return 'ok';
    } catch (e) {
      return e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'error';
    }
  }, []);

  useEffect(() => stop, [stop]);
  return { listening, start, stop };
}
