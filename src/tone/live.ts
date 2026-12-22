// 🎛 톤 (아이폰·아이패드): 네이티브 모듈(modules/practice-tone)로 마이크 → (원래 소리 + IR 울림) → 음량 → 녹음 / 이어폰
// 웹·윈도우는 live.web.ts. 모듈이 없는 빌드(Expo Go·예전 개발용 빌드·안드로이드)에서는 톤 버튼이 안 보임.
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 '음량을 낮춰 주세요'만 알려 줌.
import { Platform } from 'react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import Native from '../../modules/practice-tone/src';
import type { IrError, ToneSettings } from './tone';

export const TONE_SUPPORTED = Platform.OS === 'ios' && Native !== null;

export type PickResult = { ok: true; name: string; ms: number } | { ok: false; reason: IrError | 'notAudio' };
export type Preview = { set: (t: ToneSettings) => void; stop: () => void };
/** clipped: 녹음 중 한 번이라도 소리가 찢어질 만큼 컸는지 */
export type ToneTake = { uri: string; clipped: boolean };
export type ToneSession = { start: () => void; stop: () => Promise<ToneTake>; release: () => void };

function mod() {
  if (!Native) throw new Error('tone module is not in this build');
  return Native;
}

/** 고른 파일을 검사하고, 괜찮으면 보관 (이전 IR은 바뀜) */
export async function saveIrFile(uri: string, name: string): Promise<PickResult> {
  const r = await mod().saveIr(uri);
  return r.ok ? { ok: true, name, ms: r.ms } : r;
}

export async function clearIrFile(): Promise<void> {
  await mod().clearIr();
}

async function askMic() {
  const perm = await requestRecordingPermissionsAsync();
  if (!perm.granted) throw new Error('no microphone permission');
}

// ---------- 🎧 들어보기 (녹음 없이 이어폰으로만)
/** onClip: 소리가 너무 커서 찢어질 때마다 불림 (음량을 낮추라고 알려 주기용) */
export async function startPreview(tone: ToneSettings, onClip: () => void): Promise<Preview> {
  const m = mod();
  await askMic();
  await m.open(tone.mix, tone.levelDb, true, false);
  const sub = m.addListener('onClip', onClip);
  return {
    set: (t) => m.set(t.mix, t.levelDb, true),
    stop: () => {
      sub.remove();
      m.stop().catch(() => {});
    },
  };
}

// ---------- ⏺ 톤 입혀서 녹음
export async function openToneSession(tone: ToneSettings): Promise<ToneSession> {
  const m = mod();
  await m.open(tone.mix, tone.levelDb, tone.monitor, true);
  return {
    start: () => m.startRecording(),
    stop: async () => {
      const r = await m.stop();
      if (!r.uri) throw new Error('no recording');
      return { uri: r.uri, clipped: r.clipped };
    },
    release: () => { m.release().catch(() => {}); },
  };
}
