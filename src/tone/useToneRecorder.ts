// 녹음기
// - 🎸 Rig 소리가 켜져 있으면: 소리를 끊지 않고 켜진 엔진에서 바로 녹음 ('Rig 소리로 녹음'이 꺼져 있으면 효과를 거치지 않은 소리로)
// - 꺼져 있고 'Rig 소리로 녹음'이 켜져 있으면: 녹음하는 동안만 엔진을 켬
// - 둘 다 아니면: expo-audio 녹음기 (웹·윈도우는 고른 입력 장치로 녹음하려고 이때도 엔진)
import { useEffect, useRef, useState } from 'react';
import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { PLAIN_BY_ENGINE, TONE_SUPPORTED, type ToneTake } from './live';
import { useRig } from './RigProvider';
import { SHARING_ENABLED } from '../features';

// 1.1 공유가 켜졌을 때 웹 녹음 형식 순서: 아이폰에서도 재생되는 AAC(mp4)를 먼저, 안 되면 webm
// (live.web.ts 의 녹음과 같은 목록. 공유가 꺼져 있으면 예전 그대로 expo-audio 기본값 'audio/webm')
const SHARE_WEB_MIMES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm'];

/** 이 브라우저가 녹음할 수 있는 첫 형식 (웹이 아니거나 하나도 안 되면 'audio/webm') */
function pickWebMime(): string {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') return 'audio/webm';
  return SHARE_WEB_MIMES.find((m) => MediaRecorder.isTypeSupported(m)) ?? 'audio/webm';
}

// 녹음 설정은 앱이 켜질 때 한 번만 정함 (바뀌면 expo-audio 가 녹음기를 새로 만들어서)
const RECORD_OPTIONS = SHARING_ENABLED
  ? { ...RecordingPresets.HIGH_QUALITY, directory: 'document' as const, web: { mimeType: pickWebMime(), bitsPerSecond: 128000 } }
  : { ...RecordingPresets.HIGH_QUALITY, directory: 'document' as const };

export function useToneRecorder() {
  const { rig, host } = useRig();
  // 'document' 폴더에 저장해야 기기가 정리할 때 지워지지 않음.
  const recorder = useAudioRecorder(RECORD_OPTIONS);
  const recState = useAudioRecorderState(recorder);
  const take = useRef<{ dry: boolean } | null>(null); // Rig 엔진으로 하는 녹음 (null = expo-audio 녹음기)
  const [toneStart, setToneStart] = useState<number | null>(null);
  const [toneMs, setToneMs] = useState(0);
  const [inputName, setInputName] = useState<string | null>(null); // 녹음에 쓰는 장치 이름 (웹·윈도우)
  const recStart = useRef(0); // expo-audio 녹음이 시작된 시각 (끊김 짐작·길이 계산용)
  const recMs = useRef(0);
  const toneStartAt = useRef(0); // Rig 녹음이 시작된 시각 (녹음 길이 계산용)

  // Rig 녹음 시간 표시 (0.2초마다)
  useEffect(() => {
    if (toneStart === null) return;
    const id = setInterval(() => setToneMs(Date.now() - toneStart), 200);
    return () => clearInterval(id);
  }, [toneStart]);
  // 화면이 사라지면 녹음 정리 (Rig 소리는 그대로)
  useEffect(() => () => { if (take.current) host.finishTake(false).catch(() => {}); }, [host]);

  const release = () => {
    if (take.current) host.finishTake(false).catch(() => {});
    take.current = null;
    setToneStart(null);
  };

  /** 녹음 준비 (카운트인 전에 미리 해 둬야 마지막 박 직후 바로 녹음됨) */
  const prepare = async () => {
    release();
    let input: string | undefined;
    if (TONE_SUPPORTED && ((await host.ready()) || rig.on || PLAIN_BY_ENGINE)) {
      const dry = !rig.on;
      input = await host.prepareTake(dry);
      take.current = { dry };
    } else await recorder.prepareToRecordAsync();
    setInputName(input || null);
  };

  const record = () => {
    if (take.current) {
      host.startTake();
      const t0 = Date.now();
      toneStartAt.current = t0;
      setToneMs(0);
      setToneStart(t0);
    } else {
      recorder.record();
      recStart.current = Date.now();
    }
  };
  // 녹음기가 알려 주는 녹음 길이를 기억 (stop 때 비교)
  useEffect(() => { recMs.current = recState.durationMillis; }, [recState.durationMillis]);

  /** 녹음 멈추고 파일 주소 돌려줌. clipped: 소리가 찢어질 만큼 컸던 적이 있는지 (Rig 소리로 한 녹음만 검사),
   *  interrupted: 다른 앱이 소리를 가져가서 녹음이 중간에 끊겼을 수 있음, durationMs: 녹음 길이(밀리초) */
  const stop = async (): Promise<ToneTake & { durationMs: number }> => {
    const tk = take.current;
    if (tk) {
      // 길이는 시작 시각을 지우기 전에 계산
      const durationMs = toneStartAt.current > 0 ? Math.max(0, Date.now() - toneStartAt.current) : 0;
      toneStartAt.current = 0;
      take.current = null;
      setToneStart(null);
      const r = await host.finishTake(true);
      if (!r.uri) throw new Error('no recording');
      // '찢어졌어요' 안내는 Rig의 입력 크기를 낮추라는 말이라, 효과를 거치지 않은 녹음에서는 안 띄움
      return { ...r, clipped: r.clipped && !tk.dry, durationMs };
    }
    // 실제로 흐른 시간보다 녹음된 길이가 많이 짧으면 중간에 끊긴 것 (녹음기 숫자는 0.5초마다 바뀜)
    const wall = Date.now() - recStart.current;
    const got = recMs.current;
    await recorder.stop();
    // 길이: 녹음기가 알려 준 값, 0이면 시작부터 지난 시간
    return { uri: recorder.uri, clipped: false, interrupted: wall > 3000 && got < wall - 2000, durationMs: got > 0 ? got : Math.max(0, wall) };
  };

  return { prepare, record, stop, release, inputName, durationMillis: toneStart !== null ? toneMs : recState.durationMillis };
}
