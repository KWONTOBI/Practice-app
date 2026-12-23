// 🎸 Rig (아이폰·아이패드·안드로이드): 네이티브 모듈(modules/practice-tone)로
//   입력(폰 마이크·오디오 인터페이스) → 입력 게인 → NAM A·B → IR → 음량 → 녹음 / 이어폰
//   🔌 다른 앱 효과(AUv3)는 NAM 앞이나 맨 뒤에 하나 끼울 수 있음 (아이폰·아이패드만)
// 웹·윈도우는 live.web.ts. 모듈이 없는 빌드(Expo Go·예전 개발용 빌드)에서는 Rig 버튼이 안 보임.
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 '음량을 낮춰 주세요'만 알려 줌.
import { Platform } from 'react-native';
import { requestRecordingPermissionsAsync } from 'expo-audio';
import Native, { type AuInfo, type AuLoad, type AuView, type Meter, type NamLoad, type Route } from '../../modules/practice-tone/src';
import { rigParams, type RigSettings } from './rig';
import type { IrError } from './tone';

export const TONE_SUPPORTED = Native !== null;
/** NAM을 돌릴 수 있는지 (웹은 live.web.ts) */
export const NAM_SUPPORTED = TONE_SUPPORTED;
/** 다른 앱 효과(AUv3)를 끼울 수 있는지 (아이폰·아이패드만) */
export const AU_SUPPORTED = Platform.OS === 'ios' && TONE_SUPPORTED;
export type { AuInfo, AuLoad, AuView, Meter, NamLoad, Route };

export type IrCheck = { ok: true; ms: number; channels: number } | { ok: false; reason: IrError | 'notAudio' };
export type NamCheck = { ok: true; slimmable: boolean } | { ok: false; reason: 'notNam' | 'channels'; detail?: string };

function mod() {
  if (!Native) throw new Error('tone module is not in this build');
  return Native;
}

/** 보관함에 넣기 전에 IR 파일 검사 */
export async function checkIrFile(uri: string): Promise<IrCheck> {
  const r = await mod().checkIr(uri);
  return r.ok ? { ok: true, ms: r.ms, channels: r.channels } : { ok: false, reason: r.reason === 'stopped' ? 'notAudio' : r.reason };
}

/** 보관함에 넣기 전에 NAM 파일 검사 */
export async function checkNamFile(uri: string): Promise<NamCheck> {
  const r = await mod().checkNam(uri);
  return r.ok ? { ok: true, slimmable: r.slimmable } : { ok: false, reason: r.reason === 'channels' ? 'channels' : 'notNam', detail: r.detail };
}

/** 이 기기에 설치된 AUv3 효과 목록 (이름 순) */
export async function listAudioUnits(): Promise<AuInfo[]> {
  const list = await mod().listAudioUnits();
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

export function currentRoute(): Route | null {
  try {
    return Native ? Native.route() : null;
  } catch {
    return null;
  }
}

/** Rig에 쓸 파일 주소 (보관함에서 찾아서) */
export type RigFiles = { namA?: string; namB?: string; ir?: string };
export type LoadReport = { a?: NamLoad; b?: NamLoad; irOk?: boolean; au?: AuLoad };
export type LiveHandlers = { onMeter?: (m: Meter) => void; onRoute?: (r: Route) => void };

/** 켜져 있는 Rig. 설정·파일을 바꾸면 바로 반영 */
export type RigLive = {
  set: (rig: RigSettings, monitor: boolean) => void;
  /** 슬롯(0 = A, 1 = B) 파일 바꾸기 (uri 없음 = 비우기) */
  loadNam: (slot: 0 | 1, uri: string | undefined, lite: boolean) => Promise<NamLoad>;
  loadIr: (uri: string | undefined) => Promise<boolean>;
  /** AUv3 효과 바꾸기 (null = 비우기) */
  loadAu: (id: string | null) => Promise<AuLoad>;
  /** 효과 앱 화면 띄우기 (닫으면 끝남) */
  showAuView: () => Promise<AuView>;
  stop: () => void;
};

async function askMic() {
  const perm = await requestRecordingPermissionsAsync();
  if (!perm.granted) throw new Error('no microphone permission');
}

async function open(rig: RigSettings, files: RigFiles, monitor: boolean, record: boolean, h: LiveHandlers) {
  const m = mod();
  await askMic();
  const res = await m.open({
    namA: files.namA, liteA: rig.namA.lite, namB: files.namB, liteB: rig.namB.lite, ir: files.ir,
    au: rig.au.id ?? undefined,
    params: rigParams(rig, monitor), record,
  });
  const subs = [h.onMeter && m.addListener('onMeter', h.onMeter), h.onRoute && m.addListener('onRoute', h.onRoute)];
  h.onRoute?.(res.route);
  const unsub = () => subs.forEach((s) => s?.remove());
  const report: LoadReport = { a: res.a, b: res.b, irOk: res.ir ? res.ir.ok : undefined, au: res.au };
  return { m, unsub, report };
}

// ---------- 🎧 들어보기 / 입력 확인 (녹음 없이)
export async function startLive(rig: RigSettings, files: RigFiles, monitor: boolean, h: LiveHandlers): Promise<{ live: RigLive; report: LoadReport }> {
  const { m, unsub, report } = await open(rig, files, monitor, false, h);
  const live: RigLive = {
    set: (r, mon) => m.set(rigParams(r, mon)),
    loadNam: (slot, uri, lite) => m.loadNam(slot, uri ?? null, lite),
    loadIr: async (uri) => (await m.loadIr(uri ?? null)).ok,
    loadAu: (auId) => m.loadAu(auId),
    showAuView: () => m.showAuView(),
    stop: () => {
      unsub();
      m.stop().catch(() => {});
    },
  };
  return { live, report };
}

// ---------- ⏺ Rig 소리로 녹음
/** clipped: 녹음 중 한 번이라도 소리가 찢어질 만큼 컸는지 */
/** overload: NAM 계산이 벅차서 소리가 끊겼을 수 있음 (지금은 웹·윈도우만 알려 줌) */
/** interrupted: 다른 앱(예: 다른 앰프 앱)·전화가 소리를 가져가서 녹음이 끊겼을 수 있음 */
export type ToneTake = { uri: string; clipped: boolean; interrupted?: boolean; overload?: boolean };
/** input: 녹음에 쓰는 입력 장치 이름 (웹·윈도우만 알려 줌) */
export type ToneSession = { start: () => void; stop: () => Promise<ToneTake>; release: () => void; input?: string };
/** Rig를 끈 보통 녹음: 폰은 expo-audio 녹음기를 그대로 씀 (웹은 live.web.ts) */
export const openPlainSession: (() => Promise<ToneSession>) | null = null;

export async function openToneSession(rig: RigSettings, files: RigFiles): Promise<ToneSession> {
  const { m, unsub } = await open(rig, files, rig.monitor, true, {});
  return {
    start: () => m.startRecording(),
    stop: async () => {
      unsub();
      const r = await m.stop();
      if (!r.uri) throw new Error('no recording');
      return { uri: r.uri, clipped: r.clipped, interrupted: !!r.interrupted };
    },
    release: () => {
      unsub();
      m.release().catch(() => {});
    },
  };
}
