// 마이크(또는 오디오 인터페이스) 소리를 실시간으로 받기 (휴대폰용). 웹은 useMic.web.ts가 대신 쓰임.
// - 오디오 인터페이스: 채널 2개로 받아서 소리가 들어오는 쪽(1번/2번 입력)을 자동으로 고름
// - 듣는 중에 인터페이스·이어폰을 꽂거나 빼면 아이폰이 소리 흐름을 멈춤 → 알아채고 다시 켬
// - 지금 어떤 입력(내장 마이크 / 인터페이스 이름)으로 듣는지 알려줌
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, useAudioStream, type AudioStreamBuffer,
} from 'expo-audio';
import { createChannelPicker } from './channels';

export type MicListener = (samples: Float32Array, sampleRate: number) => void;
export type MicStartResult = 'ok' | 'denied' | 'error';
export type MicInput = { uid: string; name: string };

const CHECK_MS = 1000;
const STALL_MS = 2500; // 이만큼 소리 조각이 안 오면 멈춘 것으로 보고 다시 켬

export function useMic(onSamples: MicListener) {
  const picker = useRef(createChannelPicker());
  const lastBufAt = useRef(0);
  const cb = useRef(onSamples);
  useEffect(() => { cb.current = onSamples; });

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
  const [inputs, setInputs] = useState<MicInput[]>([]);
  const want = useRef(false);
  const busy = useRef(false);

  const closeStreams = useCallback(() => {
    for (const s of [stereo.stream, mono.stream]) {
      try { s.stop(); } catch { /* 이미 멈춤 */ }
    }
  }, [stereo.stream, mono.stream]);

  const open = useCallback(async () => {
    await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true, shouldRouteThroughEarpiece: false });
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
      const list = recorder.getAvailableInputs().map((x) => ({ uid: x.uid, name: x.name }));
      setInputs(list);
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
      await open();
      setOn(true);
      readInputs();
      return 'ok';
    } catch {
      want.current = false;
      closeStreams();
      return 'error';
    }
  }, [open, readInputs, closeStreams]);

  const stop = useCallback(() => {
    want.current = false;
    setOn(false);
    closeStreams();
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false }).catch(() => {});
  }, [closeStreams]);

  /** 입력 장치 직접 고르기 (예: 인터페이스와 이어폰 마이크가 둘 다 꽂혔을 때) */
  const chooseInput = useCallback(async (uid: string) => {
    try { recorder.setInput(uid); } catch { return; }
    await readInputs();
    await restart();
  }, [recorder, readInputs, restart]);

  // 듣는 동안 1초마다 점검: 입력 장치가 바뀌었거나 소리가 끊겼으면 다시 켬
  const inputUid = useRef<string | null>(null);
  useEffect(() => {
    if (!on) { inputUid.current = null; return; }
    const id = setInterval(async () => {
      const cur = await readInputs();
      const changed = cur && inputUid.current !== null && cur.uid !== inputUid.current;
      if (cur) inputUid.current = cur.uid;
      if (changed || Date.now() - lastBufAt.current > STALL_MS) restart();
    }, CHECK_MS);
    return () => clearInterval(id);
  }, [on, readInputs, restart]);

  useEffect(() => () => { want.current = false; }, []);

  return { listening: on, start, stop, input, inputs, chooseInput };
}
