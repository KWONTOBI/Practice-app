// 마이크(또는 오디오 인터페이스) 소리를 실시간으로 받기 (웹 브라우저용). expo-audio의 실시간 마이크 기능은 웹을 지원하지 않아 직접 만듦.
// 휴대폰용(useMic.ts)과 같게: 2채널 중 소리 나는 쪽 고르기, 입력 장치 이름 보여주기 (장치는 ⚙️ 설정에서 고름)
import { useCallback, useEffect, useRef, useState } from 'react';
import { createChannelPicker } from './channels';
import { cleanName } from '../audio/inputChoice';
import { openMic } from '../audio/webInput';

export type MicListener = (samples: Float32Array, sampleRate: number) => void;
export type MicStartResult = 'ok' | 'denied' | 'error' | 'stopped';
export type MicSource = (deliver: MicListener) => Promise<(() => void) | null>;
export type MicInput = { uid: string; name: string };

type Live = { ctx: AudioContext; media: MediaStream; node: ScriptProcessorNode };

// 브라우저는 마이크를 여러 곳에서 같이 쓸 수 있어서 source(Rig에서 나눠 듣기)는 필요 없음
export function useMic(onSamples: MicListener, _source?: MicSource) {
  const [listening, setListening] = useState(false);
  const [input, setInput] = useState<MicInput | null>(null);
  const live = useRef<Live | null>(null);
  const picker = useRef(createChannelPicker());
  const cb = useRef(onSamples);
  useEffect(() => { cb.current = onSamples; });

  const close = useCallback(() => {
    const l = live.current;
    live.current = null;
    if (l) {
      l.node.disconnect();
      l.media.getTracks().forEach((tr) => tr.stop());
      l.ctx.close().catch(() => {});
    }
  }, []);

  const stop = useCallback(() => {
    close();
    setListening(false);
  }, [close]);

  const start = useCallback(async (): Promise<MicStartResult> => {
    if (live.current) return 'ok';
    try {
      const { stream: media, device } = await openMic(); // Rig·녹음과 같은 장치
      const ctx = new AudioContext();
      const src = ctx.createMediaStreamSource(media);
      const node = ctx.createScriptProcessor(2048, 2, 1);
      picker.current.reset();
      node.onaudioprocess = (e) => {
        const b = e.inputBuffer;
        if (b.numberOfChannels < 2) { cb.current(new Float32Array(b.getChannelData(0)), ctx.sampleRate); return; }
        const l = b.getChannelData(0);
        const r = b.getChannelData(1);
        const inter = new Float32Array(l.length * 2);
        for (let i = 0; i < l.length; i++) { inter[i * 2] = l[i]; inter[i * 2 + 1] = r[i]; }
        cb.current(picker.current.pick(inter, 2), ctx.sampleRate);
      };
      src.connect(node);
      node.connect(ctx.destination); // 연결해야 처리가 돎 (출력은 무음)
      live.current = { ctx, media, node };
      setListening(true);
      setInput({ uid: device.id, name: cleanName(device.name) || '🎤' });
      return 'ok';
    } catch (e) {
      return e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'error';
    }
  }, []);

  useEffect(() => stop, [stop]);
  return { listening, start, stop, input, shared: false };
}
