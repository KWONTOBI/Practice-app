// 마이크(또는 오디오 인터페이스) 소리를 실시간으로 받기 (웹 브라우저용). expo-audio의 실시간 마이크 기능은 웹을 지원하지 않아 직접 만듦.
// 휴대폰용(useMic.ts)과 같게: 2채널 중 소리 나는 쪽 고르기, 입력 장치 이름 보여주기, 장치 고르기
import { useCallback, useEffect, useRef, useState } from 'react';
import { createChannelPicker } from './channels';

export type MicListener = (samples: Float32Array, sampleRate: number) => void;
export type MicStartResult = 'ok' | 'denied' | 'error';
export type MicInput = { uid: string; name: string };

type Live = { ctx: AudioContext; media: MediaStream; node: ScriptProcessorNode };

export function useMic(onSamples: MicListener) {
  const [listening, setListening] = useState(false);
  const [input, setInput] = useState<MicInput | null>(null);
  const [inputs, setInputs] = useState<MicInput[]>([]);
  const live = useRef<Live | null>(null);
  const deviceId = useRef<string | undefined>(undefined);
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
      // 튜너엔 소리 보정(잡음 제거·자동 음량)이 오히려 방해라서 끔. 인터페이스면 2채널로 받음
      const media = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 },
          ...(deviceId.current ? { deviceId: { exact: deviceId.current } } : {}),
        },
      });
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
      const track = media.getAudioTracks()[0];
      setInput(track ? { uid: track.getSettings().deviceId ?? '', name: track.label || '🎤' } : null);
      // 권한을 받은 뒤에야 장치 이름이 보임
      navigator.mediaDevices.enumerateDevices()
        .then((ds) => setInputs(ds.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications')
          .map((d) => ({ uid: d.deviceId, name: d.label || d.deviceId.slice(0, 8) }))))
        .catch(() => {});
      return 'ok';
    } catch (e) {
      return e instanceof DOMException && e.name === 'NotAllowedError' ? 'denied' : 'error';
    }
  }, []);

  const chooseInput = useCallback(async (uid: string) => {
    deviceId.current = uid;
    if (!live.current) return;
    close();
    await start();
  }, [close, start]);

  useEffect(() => stop, [stop]);
  return { listening, start, stop, input, inputs, chooseInput };
}
