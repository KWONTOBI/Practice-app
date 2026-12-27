// 🔈 소리 방식(재생용 / 녹음용) 바꾸기를 한곳에서.
// 아이폰은 앱 전체가 '소리 방식'을 하나만 가짐 → 메트로놈·플레이어가 '재생용'으로 바꾸면 켜져 있던 Rig의 입력이 끊김.
// 그래서 Rig가 켜져 있는 동안은 바꾸지 않고 기억만 해 뒀다가, Rig가 꺼지면 그때 바꿈.
import { setAudioModeAsync, type AudioMode } from 'expo-audio';
import { ON_MAC } from '../mac';

// 🖥 맥: 창을 숨기거나(⌘H) 내려도 노래와 녹음이 이어지게. 폰은 예전처럼 다른 앱으로 가면 멈춤
const HIDDEN: Partial<AudioMode> = ON_MAC ? { shouldPlayInBackground: true, allowsBackgroundRecording: true } : {};

export const PLAY_MODE: Partial<AudioMode> = { ...HIDDEN, playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false };
// 녹음 모드에서도 소리가 작은 수화기 스피커가 아니라 큰 스피커로 나오게
export const RECORD_MODE: Partial<AudioMode> = { ...HIDDEN, playsInSilentMode: true, allowsRecording: true, shouldRouteThroughEarpiece: false };

// 메트로놈·플레이어처럼 소리만 내는 곳: 녹음 허용은 건드리지 않음 (목표 탭에서 녹음 중에 눌러도 녹음이 끊기지 않게)
export const SOUND_MODE: Partial<AudioMode> = { ...HIDDEN, playsInSilentMode: true, shouldRouteThroughEarpiece: false };

/** 재생기 공통 설정: 하나가 멈출 때 expo-audio가 앱 전체 소리를 꺼 버리지 않게 (Rig 소리까지 끊김) */
export const KEEP_ALIVE = { keepAudioSessionActive: true } as const;

let rigOwns = false;
let told = false;
let wanted = PLAY_MODE;

/** 소리 방식 바꾸기. Rig가 켜져 있으면 Rig가 이미 재생·녹음을 다 할 수 있는 방식이라 그대로 둠 */
export async function setMode(mode: Partial<AudioMode>) {
  wanted = { ...wanted, ...mode };
  if (!rigOwns) await setAudioModeAsync(mode);
}

/** Rig가 소리 방식을 잡음(true) / 놓음(false). restore: 놓으면서 그동안 미뤄 둔 방식으로 바꿀지 */
export async function claimForRig(own: boolean, restore = false) {
  rigOwns = own;
  // 맥에서 앱을 켜자마자 Rig가 켜지면 위의 HIDDEN을 알려 줄 기회가 없음 → 엔진이 켜지기 전에 한 번
  if (own && ON_MAC && !told) {
    told = true;
    await setAudioModeAsync(RECORD_MODE).catch(() => {});
  }
  if (!own && restore) await setAudioModeAsync(wanted).catch(() => {});
}
