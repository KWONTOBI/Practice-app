// 녹음기: Rig가 켜져 있으면 Rig 소리(NAM·IR 거친 소리, 또는 인터페이스 마이크 그대로)로 녹음,
// 아니면 지금까지처럼 expo-audio 녹음기로.
import { useEffect, useRef, useState } from 'react';
import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { NAM_SUPPORTED, openPlainSession, openToneSession, TONE_SUPPORTED, type RigFiles, type ToneSession } from './live';
import type { RigSettings } from './rig';
import { findItem, type LibItem, type Library } from '../library/library';
import { useLibrary } from '../library/LibraryProvider';
import { SHARING_ENABLED } from '../features';

// 1.1 나눔이 켜졌을 때 웹 녹음 형식 순서: 아이폰에서도 재생되는 AAC(mp4)를 먼저, 안 되면 webm
// (live.web.ts 의 Rig 녹음과 같은 목록. 나눔이 꺼져 있으면 예전 그대로 expo-audio 기본값 'audio/webm')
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

/** Rig 설정의 보관함 id → 엔진에 넘길 파일 주소 (없거나 못 찾으면 비움) */
export async function rigFiles(rig: RigSettings, lib: Library, uriOf: (i: LibItem) => Promise<string>): Promise<RigFiles> {
  const get = async (id: string | null) => {
    const it = findItem(lib, id);
    return it ? uriOf(it).catch(() => undefined) : undefined;
  };
  return {
    namA: NAM_SUPPORTED ? await get(rig.namA.id) : undefined,
    namB: NAM_SUPPORTED ? await get(rig.namB.id) : undefined,
    ir: await get(rig.irId),
  };
}

export function useToneRecorder(rig: RigSettings) {
  const { lib, uriOf } = useLibrary();
  // 'document' 폴더에 저장해야 기기가 정리할 때 지워지지 않음.
  const recorder = useAudioRecorder(RECORD_OPTIONS);
  const recState = useAudioRecorderState(recorder);
  const session = useRef<ToneSession | null>(null);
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
    if (TONE_SUPPORTED && rig.on) session.current = await openToneSession(rig, await rigFiles(rig, lib, uriOf));
    else if (openPlainSession) session.current = await openPlainSession();
    else await recorder.prepareToRecordAsync();
    setInputName(session.current?.input || null);
  };

  const record = () => {
    if (session.current) {
      session.current.start();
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

  /** 녹음 멈추고 파일 주소 돌려줌. clipped: 소리가 찢어질 만큼 컸던 적이 있는지 (Rig 녹음만 검사),
   *  interrupted: 다른 앱이 소리를 가져가서 녹음이 중간에 끊겼을 수 있음, durationMs: 녹음 길이(밀리초) */
  const stop = async (): Promise<{ uri: string | null; clipped: boolean; interrupted: boolean; overload?: boolean; durationMs: number }> => {
    const s = session.current;
    if (s) {
      // 길이는 시작 시각을 지우기 전에 계산
      const durationMs = toneStartAt.current > 0 ? Math.max(0, Date.now() - toneStartAt.current) : 0;
      toneStartAt.current = 0;
      session.current = null;
      setToneStart(null);
      const r = await s.stop();
      return { ...r, interrupted: !!r.interrupted, durationMs };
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
