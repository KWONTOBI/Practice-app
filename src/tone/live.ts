// 🎸 Rig (아이폰·아이패드·안드로이드): 네이티브 모듈(modules/practice-tone)로
//   입력(폰 마이크·오디오 인터페이스) → 입력 게인 → 🎛 앞 이펙터 → NAM A·B → IR → 🎛 뒤 이펙터 → 음량 → 녹음 / 이어폰
//   🔌 외부 이펙트(AUv3)는 NAM 앞이나 맨 뒤에 하나 끼울 수 있음 (아이폰·아이패드만)
// 웹·윈도우는 live.web.ts. 모듈이 없는 빌드(Expo Go·예전 개발용 빌드)에서는 Rig 버튼이 안 보임.
// 소리를 누르거나 깎는 장치(리미터·EQ)는 없음. 너무 크면 '음량을 낮춰 주세요'만 알려 줌.
import { Platform } from 'react-native';
import { getRecordingPermissionsAsync, requestRecordingPermissionsAsync } from 'expo-audio';
import Native, { type AuInfo, type AuLoad, type AuView, type AwayInfo, type Meter, type NamLoad, type Route, type UsbDirect } from '../../modules/practice-tone/src';
import { MicDenied, rigParams, usableAu, type RigSettings } from './rig';
import type { IrError } from './tone';
import { FX_COUNT } from './fx';

export const TONE_SUPPORTED = Native !== null;
/** NAM을 돌릴 수 있는지 (웹은 live.web.ts) */
export const NAM_SUPPORTED = TONE_SUPPORTED;
/** 외부 이펙트(AUv3)를 끼울 수 있는지 (아이폰·아이패드만) */
export const AU_SUPPORTED = Platform.OS === 'ios' && TONE_SUPPORTED;
let fxOk: boolean | null = null;
/** 🎛 기본 이펙터를 쓸 수 있는 빌드인지 (예전 빌드에는 없음). 처음 물어볼 때 한 번만 확인 */
export function fxSupported(): boolean {
  if (fxOk === null) {
    try {
      fxOk = Native?.fxCount?.() === FX_COUNT;
    } catch {
      fxOk = false;
    }
  }
  return fxOk;
}

/** 🎚 내 톤: 외부 이펙트의 노브 설정을 톤마다 기억 / 되돌리기 / 지우기 (아이폰·아이패드만, 다른 곳에서는 아무 일도 안 함) */
export async function auTone(what: 'keep' | 'use', auId: string, toneId: string): Promise<void> {
  if (AU_SUPPORTED) await (what === 'keep' ? Native?.keepAuTone?.(auId, toneId) : Native?.applyAuTone?.(auId, toneId));
}
export async function dropAuTone(toneId: string): Promise<void> {
  if (AU_SUPPORTED) await Native?.dropAuTone?.(toneId);
}
export type { AuInfo, AuLoad, AuView, AwayInfo, Meter, NamLoad, Route, UsbDirect };

export type IrCheck = { ok: true; ms: number; channels: number } | { ok: false; reason: IrError | 'notAudio' };
export type NamCheck = { ok: true; slimmable: boolean } | { ok: false; reason: 'notNam' | 'channels'; detail?: string };
export type SongCheck = { ok: true } | { ok: false; reason: 'locked' | 'notSong'; detail?: string };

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

/** 보관함에 넣기 전에 노래 파일 검사 (애플 기기만. 다른 곳은 늘 통과). 검사하다 문제가 생기면 막지 않고 통과 */
export async function checkSongFile(uri: string): Promise<SongCheck> {
  try {
    return (await Native?.checkSong?.(uri)) ?? { ok: true };
  } catch {
    return { ok: true };
  }
}

/** 이 기기에 설치된 AUv3 효과 목록 (이름 순, 여기서는 쓸모없는 앱은 뺌) */
export async function listAudioUnits(): Promise<AuInfo[]> {
  const list = await mod().listAudioUnits();
  return list.filter(usableAu).sort((a, b) => a.name.localeCompare(b.name));
}

export function currentRoute(): Route | null {
  try {
    return Native ? Native.route() : null;
  } catch {
    return null;
  }
}

/** 앱을 켤 때 저절로 켜도 되는지: 마이크 권한을 이미 받았을 때만 (켜자마자 권한 창이 뜨지 않게) */
export async function canAutoStart(): Promise<boolean> {
  return TONE_SUPPORTED && (await getRecordingPermissionsAsync()).granted;
}

/** Rig에 쓸 파일 주소 (보관함에서 찾아서) */
export type RigFiles = { namA?: string; namB?: string; ir?: string };
export type LoadReport = { a?: NamLoad; b?: NamLoad; irOk?: boolean; au?: AuLoad };
/** onStale: 입력 장치가 빠지거나 바뀌어서 다시 켜야 함 (웹·윈도우만. 폰은 엔진이 알아서 다시 연결) */
export type LiveHandlers = { onMeter?: (m: Meter) => void; onRoute?: (r: Route) => void; onStale?: () => void };

/** 녹음 하나의 결과. clipped: 소리가 찢어질 만큼 컸던 적이 있는지
 *  overload: NAM 계산이 벅차서 소리가 끊겼을 수 있음 (웹·윈도우·안드로이드만 알려 줌)
 *  interrupted: 다른 앱(예: 다른 앰프 앱)·전화가 소리를 가져가서 녹음이 끊겼을 수 있음 */
export type ToneTake = { uri: string | null; clipped: boolean; interrupted: boolean; overload?: boolean;
  /** 녹음 파일에 빠진 자리가 있음 → 그 뒤는 시각이 어긋나서 노래를 섞으면 안 됨 */
  gap?: boolean;
  /** 🎧 플레이어의 노래: 녹음하면서 바로 섞음 / 스피커 소리를 마이크가 들음, 더한 소리가 너무 컸는지 (웹·윈도우만 알려 줌) */
  backing?: 'mixed' | 'mic'; mixClipped?: boolean;
  /** 자동이 듣는 입력은 내내 조용했고 이 채널(0 = 1번)에서 소리가 났음 */
  elsewhere?: number };

/** 앱 버전 (빌드 번호). 모르면 null */
export function appVersion(): string | null {
  try {
    return Native?.appVersion?.() ?? null;
  } catch {
    return null;
  }
}

/** 소리가 끊기는 까닭 찾기용 한 줄 (영어, 안드로이드만. 화면을 캡처해서 문의할 때 씀) */
export function soundHealth(): string {
  try {
    return Native?.health?.() ?? '';
  } catch {
    return '';
  }
}

/** 🔌 USB 직접 연결 (시험 중, 안드로이드만): 지금 상태. 쓸 수 없으면 null */
export function usbDirect(): UsbDirect | null {
  try {
    return Native?.usbDirect?.() ?? null;
  } catch {
    return null;
  }
}
/** 켜고 끄기. 소리가 나는 중이면 다시 연결될 때까지 기다림 */
/** 🧪 (시험판, 안드로이드만) 소리를 여는 방법 1~4. 4 = 지금 방식 */
export async function setSoundTrial(n: number): Promise<void> {
  await Native?.trial?.(n);
}

export async function setUsbDirect(on: boolean): Promise<void> {
  await Native?.setUsbDirect?.(on);
}
/** 직접 연결 중에도 노래·메트로놈이 인터페이스로 나가게 재생기를 알려 줌 (src/audio/player.ts) */
export function attachPlayer(player: object) {
  try {
    Native?.attachPlayer?.(player);
  } catch {
    // 재생은 원래대로 됨
  }
}

/** 🎙 녹음하는 동안 화면이 저절로 꺼지지 않게: 꺼지면 폰 녹음기와 노래가 멈춤 */
export function keepAwake(on: boolean) {
  try {
    Native?.keepAwake?.(on);
  } catch {
    // 못 켜 둬도 녹음은 그대로
  }
}

/** 튜너에 넘겨 줄 생소리 꺼내는 간격 */
const TAP_MS = 50;
let tapNo = 0;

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
  /** 소리를 끊지 않고 녹음: 준비 → 시작 → 끝. dry = 효과를 거치지 않은 소리로 */
  prepareRecording: (dry: boolean) => Promise<void>;
  startRecording: () => void;
  finishRecording: (keep: boolean) => Promise<ToneTake>;
  /** 잠깐 멈춤 / 다시 (불러온 것은 그대로) */
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  stop: () => Promise<void>;
  /** 🎤 효과를 거치기 전 소리를 나눠 받기 (튜너용). 돌려준 함수를 부르면 그만. 없으면 못 하는 빌드·웹 */
  tapInput?: (cb: (samples: Float32Array, sampleRate: number) => void) => () => void;
  /** 마지막으로 다른 앱을 보고 온 동안 소리가 났는지 (아이폰만) */
  awayInfo?: () => AwayInfo | null;
  /** 입력 장치 이름 (웹·윈도우만 알려 줌) */
  input?: string;
};

/** 보통 녹음(Rig 소리로 녹음 끔)도 이 엔진으로 하는지. 폰은 expo-audio 녹음기를 그대로 씀 */
export const PLAIN_BY_ENGINE = false;

/** 입력·출력 켜기. stop을 부를 때까지 계속 소리가 남 (monitor가 true일 때). 마이크 권한이 없으면 MicDenied.
 *  notice: 켜져 있는 동안 안드로이드 알림 칸에 보일 말 (다른 앱을 보는 동안에도 마이크를 쓰려면 꼭 있어야 함) */
export async function startLive(rig: RigSettings, files: RigFiles, monitor: boolean, h: LiveHandlers, notice?: string): Promise<{ live: RigLive; report: LoadReport }> {
  const m = mod();
  if (!(await requestRecordingPermissionsAsync()).granted) throw new MicDenied();
  const res = await m.open({
    namA: files.namA, liteA: rig.namA.lite, namB: files.namB, liteB: rig.namB.lite, ir: files.ir,
    au: rig.au.id ?? undefined,
    notice,
    params: rigParams(rig, monitor),
  });
  const subs = [h.onMeter && m.addListener('onMeter', h.onMeter), h.onRoute && m.addListener('onRoute', h.onRoute)];
  h.onRoute?.(res.route);
  const live: RigLive = {
    set: (r, mon) => m.set(rigParams(r, mon)),
    loadNam: (slot, uri, lite) => m.loadNam(slot, uri ?? null, lite),
    loadIr: async (uri) => (await m.loadIr(uri ?? null)).ok,
    loadAu: (auId) => m.loadAu(auId),
    showAuView: () => m.showAuView(),
    prepareRecording: (dry) => m.prepareRecording(dry),
    startRecording: () => m.startRecording(),
    finishRecording: async (keep) => {
      const r = await m.finishRecording(keep);
      return { uri: r.uri ?? null, clipped: r.clipped, interrupted: !!r.interrupted, overload: !!r.overload, gap: r.gap ?? (Platform.OS === 'ios' && !!r.interrupted) };
    },
    pause: () => m.pause(),
    resume: () => m.resume(),
    tapInput: typeof m.readInput !== 'function' ? undefined : (cb) => {
      const no = ++tapNo;
      m.tapInput?.(true);
      const id = setInterval(() => {
        const bytes = m.readInput?.();
        if (!bytes || bytes.byteLength <= 4) return;
        const all = new Float32Array(bytes.slice().buffer); // 맨 앞 숫자 하나는 샘플레이트
        cb(all.subarray(1), all[0]);
      }, TAP_MS);
      return () => {
        clearInterval(id);
        if (no === tapNo) m.tapInput?.(false); // 그 사이 새로 켠 것이 있으면 그대로 둠
      };
    },
    awayInfo: () => m.awayInfo?.() ?? null,
    stop: () => {
      subs.forEach((s) => s?.remove());
      return m.stop();
    },
  };
  return { live, report: { a: res.a, b: res.b, irOk: res.ir ? res.ir.ok : undefined, au: res.au } };
}
