// 녹음기
// - 🎸 Rig 소리가 켜져 있으면: 소리를 끊지 않고 켜진 엔진에서 바로 녹음 ('Rig 소리로 녹음'이 꺼져 있으면 효과를 거치지 않은 소리로)
// - 꺼져 있고 'Rig 소리로 녹음'이 켜져 있으면: 녹음하는 동안만 엔진을 켬
// - 둘 다 아니면: expo-audio 녹음기 (웹·윈도우는 고른 입력 장치로 녹음하려고 이때도 엔진)
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { RecordingPresets, useAudioRecorder, useAudioRecorderState } from 'expo-audio';
import { currentRoute, keepAwake, PLAIN_BY_ENGINE, TONE_SUPPORTED, type ToneTake } from './live';
import { speakerLoop } from './rig';
import { ON_MAC } from '../mac';
import { useRig } from './RigProvider';
import { backingGain, pauseSpotter } from '../player/backing';
import { backingSettings, watchBacking, type BackingWatch } from '../player/backingStore';
import { MIX_SUPPORTED, type MixJob } from '../player/mix';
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

/** 🎧 녹음하는 동안 플레이어에서 노래가 나왔으면: 그 이름과, 녹음에 어떻게 들어갔는지.
 *  in = 들어감, todo = 녹음이 끝난 뒤 섞어야 함(폰), off = 설정에서 끔, unsupported = 못 하는 브라우저·예전 빌드,
 *  cut = 녹음이 중간에 멈췄던 적이 있어서 안 섞음 (자리가 어긋난 노래로 연주를 덮지 않게). rig: Rig를 켠 녹음이라 까닭이 화면 잠금이 아니라 소리를 가져간 다른 앱 */
export type TakeSong = { name: string; how: 'in' | 'off' | 'unsupported' } | { name: string; how: 'cut'; rig: boolean } | { name: string; how: 'todo'; job: MixJob };

/** 소리가 폰 안까지 들어오는 데 걸리는 시간(밀리초). 노래를 그만큼 늦게 놓음 */
const INPUT_LAG_MS = Platform.OS === 'android' ? 20 : 12;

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
  const spotter = useRef(pauseSpotter()); // expo-audio 녹음이 중간에 멈췄는지 (아이폰: 녹음된 길이로)
  const left = useRef(false); // expo-audio 녹음 중에 화면을 잠그거나 다른 앱으로 갔는지 (폰은 이때 녹음을 멈춤)
  const toneStartAt = useRef(0); // Rig 녹음이 시작된 시각 (녹음 길이 계산용)
  const watch = useRef<BackingWatch | null>(null); // 🎧 녹음하는 동안 노래의 어디가 들리는지 적는 중
  const nearMic = useRef(false); // 폰 스피커 + 폰 마이크 (노래를 마이크가 이미 들음)
  const [song, setSong] = useState<string | null>(null); // 지금 녹음에 같이 들어가는 노래 이름

  // Rig 녹음 시간 표시 (0.2초마다)
  useEffect(() => {
    if (toneStart === null) return;
    const id = setInterval(() => setToneMs(Date.now() - toneStart), 200);
    return () => clearInterval(id);
  }, [toneStart]);
  // 화면이 사라지면 녹음 정리 (Rig 소리는 그대로)
  useEffect(() => () => {
    if (take.current) host.finishTake(false).catch(() => {});
    watch.current?.stop();
    keepAwake(false);
  }, [host]);
  useEffect(() => {
    if (ON_MAC) return; // 맥은 창을 숨겨도 녹음이 이어짐 (src/audio/session.ts)
    const sub = AppState.addEventListener('change', (st) => { if (st === 'background') left.current = true; });
    return () => sub.remove();
  }, []);

  const release = () => {
    watch.current?.stop();
    watch.current = null;
    setSong(null);
    if (take.current) host.finishTake(false).catch(() => {});
    take.current = null;
    setToneStart(null);
    keepAwake(false);
  };

  /** 녹음 준비 (미리 해 둬야 마지막 박 직후에, 또는 노래와 함께 바로 녹음됨) */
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
    nearMic.current = speakerLoop(currentRoute());
    if (take.current) {
      host.startTake();
      const t0 = Date.now();
      toneStartAt.current = t0;
      setToneMs(0);
      setToneStart(t0);
    } else {
      recorder.record();
      recStart.current = Date.now();
      spotter.current = pauseSpotter();
      left.current = false;
    }
    keepAwake(true);
    watch.current?.stop();
    // 녹음에 들어갈 때만 카드에 노래 이름을 보여 줌
    const goesIn = nearMic.current || (MIX_SUPPORTED && backingSettings().on);
    watch.current = watchBacking((name) => { if (goesIn) setSong(name); });
  };
  /** 🎧 이 녹음에 노래가 어떻게 들어가는지 (노래를 안 틀었으면 undefined) */
  const songOf = (r: ToneTake, begin: number, end: number, endSec: number, cut: boolean, rig: boolean): TakeSong | undefined => {
    const w = watch.current;
    watch.current = null;
    setSong(null);
    if (!w) return undefined;
    const set = backingSettings();
    const songs = w.finish(begin, end, INPUT_LAG_MS);
    const name = w.heard();
    if (!name) return undefined;
    if (r.backing || nearMic.current) return { name, how: 'in' };
    if (!set.on) return { name, how: 'off' };
    if (!MIX_SUPPORTED || Platform.OS === 'web') return { name, how: 'unsupported' };
    if (cut) return { name, how: 'cut', rig };
    return songs.length > 0 ? { name, how: 'todo', job: { songs, gain: backingGain(set), endSec } } : undefined;
  };
  // 녹음기가 알려 주는 녹음 길이를 기억 (stop 때 비교)
  useEffect(() => {
    recMs.current = recState.durationMillis;
    if (Platform.OS === 'ios' && recState.isRecording) spotter.current.see(Date.now(), recorder.currentTime * 1000);
  }, [recState.durationMillis, recState.isRecording, recorder]);

  /** 녹음 멈추고 파일 주소 돌려줌. clipped: 소리가 찢어질 만큼 컸던 적이 있는지 (Rig 소리로 한 녹음만 검사),
   *  interrupted: 다른 앱이 소리를 가져가서 녹음이 중간에 끊겼을 수 있음, durationMs: 녹음 길이(밀리초) */
  const stop = async (): Promise<ToneTake & { durationMs: number; song?: TakeSong }> => {
    const tk = take.current;
    keepAwake(false);
    if (tk) {
      const began = toneStartAt.current;
      // 길이는 시작 시각을 지우기 전에 계산
      const durationMs = toneStartAt.current > 0 ? Math.max(0, Date.now() - toneStartAt.current) : 0;
      toneStartAt.current = 0;
      take.current = null;
      setToneStart(null);
      const end = Date.now();
      const r = await host.finishTake(true);
      if (!r.uri) throw new Error('no recording');
      // '찢어졌어요' 안내는 Rig의 입력 크기를 낮추라는 말이라, 효과를 거치지 않은 녹음에서는 안 띄움
      const song = songOf(r, began, end, 0, !!r.gap, !tk.dry);
      return { ...r, clipped: r.clipped && !tk.dry, mixClipped: !!r.mixClipped && song?.how === 'in', durationMs, song };
    }
    // 실제로 흐른 시간보다 녹음된 길이가 많이 짧으면 중간에 끊긴 것 (녹음기 숫자는 0.5초마다 바뀜)
    const wall = Date.now() - recStart.current;
    const got = recMs.current;
    const end = Date.now();
    // 시작한 순간: 아이폰 녹음기는 지금까지 녹음한 길이를 정확히 알려 줘서 거꾸로 계산, 안드로이드는 몰라서 끝나는 순간에 맞춤
    const recorded = Platform.OS === 'ios' ? recorder.currentTime * 1000 : 0;
    const began = Platform.OS === 'ios' ? end - recorded : recStart.current;
    const paused = left.current || (Platform.OS === 'ios' && spotter.current.paused(end, recorded));
    await recorder.stop();
    // 길이: 녹음기가 알려 준 값, 0이면 시작부터 지난 시간
    const r: ToneTake = { uri: recorder.uri, clipped: false, interrupted: wall > 3000 && got < wall - 2000 };
    return { ...r, durationMs: got > 0 ? got : Math.max(0, wall), song: songOf(r, began, end, Platform.OS === 'android' ? (end - began) / 1000 : 0, paused || r.interrupted, false) };
  };

  return { prepare, record, stop, release, inputName, song, durationMillis: toneStart !== null ? toneMs : recState.durationMillis };
}
