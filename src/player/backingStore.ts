// 🎧 플레이어(노래)와 목표 화면의 녹음을 이어 주는 곳: 지금 플레이어에 올려 둔 노래 + '녹음에 같이 넣기' 설정
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import type { AudioPlayer } from 'expo-audio';
import { loadSetting, saveSetting } from '../storage';
import { BACKING_KEY, buildParts, DEFAULT_BACKING, parseBacking, type BackingSettings, type Sample, type SongParts } from './backing';

/** 지금 속도 → 새 속도 (%). 빠르게 여러 번 눌러도 하나도 안 빠지게 */
export type SetRate = (next: (now: number) => number) => void;
export type BackingSong = {
  player: AudioPlayer; uri: string; name: string; rate: number;
  /** 구간 반복이 켜져 있으면 A 자리(초) */
  loopA: number | null;
  /** 재생 속도(%) 바꾸기 → 플레이어 화면의 속도도 같이 바뀜 */
  setRate: SetRate;
};

let song: BackingSong | null = null;
let settings = DEFAULT_BACKING;
let asked = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((l) => l());

/** 설정을 바꾸기 전에 불러온 값이 늦게 와서 덮어쓰지 않게 */
function ask() {
  if (asked) return;
  asked = true;
  const before = settings;
  loadSetting(BACKING_KEY, parseBacking).then((v) => { if (settings === before) { settings = v; tell(); } });
}

export const onBacking = (l: () => void) => {
  ask();
  listeners.add(l);
  return () => { listeners.delete(l); };
};
export const backingSong = () => song;
export const backingSettings = () => settings;
export const setBackingSong = (s: BackingSong | null) => { song = s; tell(); };
export const setBackingSettings = (s: BackingSettings) => {
  asked = true;
  settings = s;
  tell();
  saveSetting(BACKING_KEY, s).catch(() => {});
};
export const useBackingSong = () => useSyncExternalStore(onBacking, backingSong, () => null);
export const useBackingSettings = () => useSyncExternalStore(onBacking, backingSettings, () => DEFAULT_BACKING);

export type BackingWatch = {
  /** 지금까지 노래가 한 번이라도 나왔으면 그 이름 */
  heard: () => string | null;
  /** 그만 적고 노래 조각들을 돌려줌. t0 = 녹음이 시작된 시각, end = 끝난 시각, lagMs = 노래를 늦출 만큼 (밀리초) */
  finish: (t0: number, end: number, lagMs: number) => SongParts[];
  stop: () => void;
};

const EVERY_MS = 50;

/** 녹음하는 동안 노래의 어디가 들리는지 적어 둠 (구간 반복·멈춤·속도 바꾸기까지 그대로 따라가려고).
 *  onHeard: 노래가 나오기 시작하면(다른 노래로 바뀌어도) 이름을 알려 줌 */
export function watchBacking(onHeard: (name: string) => void): BackingWatch {
  const samples: Sample[] = [];
  let name: string | null = null;
  const look = () => {
    const s = song;
    if (!s) return;
    try {
      const pos = s.player.currentTime;
      const t = Date.now() / 1000;
      const playing = s.player.playing;
      if (playing && name !== s.name) {
        name = s.name;
        onHeard(name);
      }
      samples.push({ t, uri: s.uri, pos, rate: s.rate / 100, playing });
    } catch {
      // 재생기가 정리되는 중 → 다음에 다시
    }
  };
  look();
  const id = setInterval(look, EVERY_MS);
  // 안드로이드는 앱을 나가면 위의 시계가 멈춤 → 나가고 돌아오는 순간에도 재서, 노래가 멈춘 동안을 '나온 것'으로 세지 않게
  const sub = AppState.addEventListener('change', look);
  const stop = () => {
    clearInterval(id);
    sub.remove();
  };
  return {
    heard: () => name,
    stop,
    finish: (t0, end, lagMs) => {
      look();
      stop();
      return buildParts(samples, t0 / 1000, end / 1000, lagMs / 1000);
    },
  };
}
