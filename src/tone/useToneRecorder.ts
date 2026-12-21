// 녹음기: 톤이 켜져 있으면(웹·윈도우) IR을 입혀서 녹음, 아니면 지금까지처럼 expo-audio 녹음기로.
import { useEffect, useRef, useState } from 'react';
import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { openToneSession, TONE_SUPPORTED, type ToneSession } from './live';
import type { ToneSettings } from './tone';

export function useToneRecorder(tone: ToneSettings) {
  // 'document' 폴더에 저장해야 기기가 정리할 때 지워지지 않음.
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, directory: 'document' });
  const recState = useAudioRecorderState(recorder);
  const session = useRef<ToneSession | null>(null);
  const [toneStart, setToneStart] = useState<number | null>(null);
  const [toneMs, setToneMs] = useState(0);

  // 톤 녹음 시간 표시 (0.2초마다)
  useEffect(() => {
    if (toneStart === null) return;
    const id = setInterval(() => setToneMs(Date.now() - toneStart), 200);
    return () => clearInterval(id);
  }, [toneStart]);
  // 화면이 사라지면 마이크 끄기
  useEffect(() => () => session.current?.release(), []);

  const release = () => {
    session.current?.release();
    session.current = null;
    setToneStart(null);
  };

  /** 녹음 준비 (카운트인 전에 미리 해 둬야 마지막 박 직후 바로 녹음됨) */
  const prepare = async () => {
    release();
    if (TONE_SUPPORTED && tone.on && tone.irName) session.current = await openToneSession(tone);
    else await recorder.prepareToRecordAsync();
  };

  const record = () => {
    if (session.current) {
      session.current.start();
      setToneMs(0);
      setToneStart(Date.now());
    } else {
      recorder.record();
    }
  };

  /** 녹음 멈추고 파일 주소 돌려줌. clipped: 소리가 찢어질 만큼 컸던 적이 있는지 (톤 녹음만 검사) */
  const stop = async (): Promise<{ uri: string | null; clipped: boolean }> => {
    const s = session.current;
    if (s) {
      session.current = null;
      setToneStart(null);
      return s.stop();
    }
    await recorder.stop();
    return { uri: recorder.uri, clipped: false };
  };

  return { prepare, record, stop, release, durationMillis: toneStart !== null ? toneMs : recState.durationMillis };
}
