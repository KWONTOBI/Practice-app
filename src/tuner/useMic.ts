// 마이크(또는 오디오 인터페이스) 소리를 실시간으로 받기 (휴대폰용). 웹은 useMic.web.ts가 대신 쓰임.
// - 오디오 인터페이스: 채널 2개로 받아서 소리가 들어오는 쪽(1번/2번 입력)을 자동으로 고름
// - 듣는 중에 인터페이스·이어폰을 꽂거나 빼면 아이폰이 소리 흐름을 멈춤 → 알아채고 다시 켬
// - 🎸 Rig가 켜져 있으면 마이크를 따로 켜지 않고 Rig가 받은 생소리를 나눠 들음 (source) → Rig 소리가 안 끊김
// - 지금 어떤 입력(내장 마이크 / 인터페이스 이름)으로 듣는지 알려줌
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RecordingPresets, requestRecordingPermissionsAsync, useAudioRecorder, useAudioStream, type AudioStreamBuffer,
} from 'expo-audio';
import { createChannelPicker } from './channels';
import { PLAY_MODE, RECORD_MODE, setMode } from '../audio/session';

export type MicListener = (samples: Float32Array, sampleRate: number) => void;
export type MicStartResult = 'ok' | 'denied' | 'error' | 'stopped';
/** 소리를 나눠 줄 곳 (Rig). 돌려준 함수를 부르면 그만. 나눠 줄 수 없으면 null → 마이크를 직접 켬 */
export type MicSource = (deliver: MicListener) => Promise<(() => void) | null>;
export type MicInput = { uid: string; name: string };

const CHECK_MS = 1000;
const STALL_MS = 2500; // 이만큼 소리 조각이 안 오면 멈춘 것으로 보고 다시 켬

export function useMic(onSamples: MicListener, source?: MicSource) {
  const picker = useRef(createChannelPicker());
  const lastBufAt = useRef(0);
  const cb = useRef(onSamples);
  const src = useRef(source);
  useEffect(() => { cb.current = onSamples; src.current = source; });
  /** 나눠 듣는 중이면 그만두는 함수 */
  const untap = useRef<(() => void) | null>(null);
  const [shared, setShared] = useState(false);
  const startNo = useRef(0);
  const closeTap = useCallback(() => {
    untap.current?.();
    untap.current = null;
  }, []);

  const onBuffer = useCallback((b: AudioStreamBuffer) => {
    lastBufAt.current = Date.now();
    cb.current(picker.current.pick(new Float32Array(b.data), b.channels), b.sampleRate);
  }, []);
  // 2채널로 먼저 시도하고, 안 되는 기기면 1채널로
  const stereo = useAudioStream({ sampleRate: 48000, channels: 2, encoding: 'float32', onBuffer });
  const mono = useAudioStream({ sampleRate: 48000, channels: 1, encoding: 'float32', onBuffer });
  // 입력 장치 이름을 알아내는 데만 씀 (녹음은 안 함)
  const recorder = useAudioRecorder(RecordingPresets.LOW_QUALITY);

  const [on, setOn] = useState(false);
  const [input, setInput] = useState<MicInput | null>(null);
  const want = useRef(false);
  const busy = useRef(false);

  const closeStreams = useCallback(() => {
    for (const s of [stereo.stream, mono.stream]) {
      try { s.stop(); } catch { /* 이미 멈춤 */ }
    }
  }, [stereo.stream, mono.stream]);

  const open = useCallback(async () => {
    await setMode(RECORD_MODE);
    picker.current.reset();
    lastBufAt.current = Date.now();
    try {
      await stereo.stream.start();
    } catch {
      await mono.stream.start();
    }
  }, [stereo.stream, mono.stream]);

  const readInputs = useCallback(async (): Promise<MicInput | null> => {
    try {
      const cur = await recorder.getCurrentInput();
      const next = cur ? { uid: cur.uid, name: cur.name } : null;
      setInput((prev) => (prev?.uid === next?.uid && prev?.name === next?.name ? prev : next));
      return next;
    } catch {
      return null;
    }
  }, [recorder]);

  const restart = useCallback(async () => {
    if (busy.current || !want.current) return;
    busy.current = true;
    try {
      closeStreams();
      await new Promise((r) => setTimeout(r, 300));
      if (want.current) await open();
    } catch { /* 다음 점검 때 다시 시도 */ } finally {
      busy.current = false;
    }
  }, [closeStreams, open]);

  const start = useCallback(async (): Promise<MicStartResult> => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return 'denied';
    try {
      want.current = true;
      closeTap();
      const no = ++startNo.current;
      const off = (await src.current?.((x, sr) => cb.current(x, sr))) ?? null;
      if (!want.current || no !== startNo.current) { off?.(); return 'stopped'; } // 켜는 사이에 화면을 떠났거나 다시 누름
      setShared(!!off);
      if (off) {
        untap.current = off;
        setOn(true);
        return 'ok';
      }
      await open();
      setOn(true);
      readInputs();
      return 'ok';
    } catch {
      want.current = false;
      closeStreams();
      return 'error';
    }
  }, [open, readInputs, closeStreams, closeTap]);

  const stop = useCallback(() => {
    want.current = false;
    setOn(false);
    if (untap.current) { closeTap(); return; } // 마이크를 직접 켠 적이 없음
    closeStreams();
    setMode(PLAY_MODE).catch(() => {});
  }, [closeStreams, closeTap]);

  // 듣는 동안 1초마다 점검: 입력 장치가 바뀌었거나 소리가 끊겼으면 다시 켬
  const inputUid = useRef<string | null>(null);
  useEffect(() => {
    if (!on || shared) { inputUid.current = null; return; }
    const id = setInterval(async () => {
      const cur = await readInputs();
      const changed = cur && inputUid.current !== null && cur.uid !== inputUid.current;
      if (cur) inputUid.current = cur.uid;
      if (changed || Date.now() - lastBufAt.current > STALL_MS) restart();
    }, CHECK_MS);
    return () => clearInterval(id);
  }, [on, shared, readInputs, restart]);

  useEffect(() => () => { want.current = false; closeTap(); }, [closeTap]);

  return { listening: on, start, stop, input, shared };
}
