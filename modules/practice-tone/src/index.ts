// 🎸 Rig 네이티브 모듈 (아이폰·아이패드·안드로이드). 이 모듈이 없는 빌드(예전 개발용 빌드·Expo Go)에서는 null
// AUv3(listAudioUnits·loadAu·showAuView)는 애플 기기만: 안드로이드에서는 빈 목록·실패를 돌려줌
import { requireOptionalNativeModule, type NativeModule } from 'expo';

export type IrReason = 'empty' | 'tooLong' | 'silent' | 'notAudio' | 'stopped';
export type IrCheck = { ok: true; ms: number; channels: number } | { ok: false; reason: IrReason };

export type NamReason = 'notNam' | 'channels' | 'stopped';
/** detail: 실패한 진짜 이유 (영어, 원인 찾기용) */
export type NamCheck = { ok: true; slimmable: boolean; rate: number } | { ok: false; reason: NamReason; detail?: string };
/** 불러온 결과. halfRate = Lite인데 작은 모델이 없어서 반 속도로 계산 중, rateMismatch = 모델과 기기 샘플레이트가 다름 */
export type NamLoad =
  | { ok: true; slimmable?: boolean; halfRate?: boolean; rateMismatch?: boolean }
  | { ok: false; reason: NamReason; detail?: string };

/** 🔌 설치된 AUv3 효과. kind: effect = 보통 효과, music = MIDI도 받는 효과 */
export type AuInfo = { id: string; name: string; maker: string; kind: 'effect' | 'music' };
/** AUv3 불러온 결과. noInput = 소리를 받지 않는 것(악기 등), format = 소리 모양이 안 맞음, timeout = 효과 앱이 15초 안에 안 뜸 */
export type AuReason = 'failed' | 'timeout' | 'noInput' | 'format' | 'stopped';
export type AuLoad = { ok: true; name?: string } | { ok: false; reason: AuReason; detail?: string };
export type AuView = { ok: true } | { ok: false; reason: 'stopped' | 'none' | 'noView' | 'noScreen' };

/** builtIn = 폰 마이크·스피커, usb = 오디오 인터페이스, wired = 유선 이어폰, receiver = 통화 스피커 */
export type PortType = 'builtIn' | 'usb' | 'wired' | 'bluetooth' | 'receiver' | 'other' | 'none';
export type Route = {
  input: { type: PortType; name: string; channels: number };
  output: { type: PortType; name: string };
};

export type RigParams = {
  inputGainDb: number;
  namOn: boolean;
  /** 0 = A만, 1 = B만, 사이 = 섞기 */
  namMix: number;
  irOn: boolean;
  irMix: number;
  levelDb: number;
  /** 내 소리를 이어폰·인터페이스로 듣기 */
  monitor: boolean;
  /** 입력 채널: -2 = 자동(소리가 들어오는 쪽), -1 = 모든 채널 평균, 0 이상 = 그 채널 하나 (0 = 1번) */
  channel: number;
  /** AUv3 효과 켜기 */
  auOn: boolean;
  /** AUv3 위치: true = 맨 뒤(스테레오), false = NAM 앞 */
  auPost: boolean;
};

/** auDead: AUv3 효과 앱이 멈춤 (원래 소리로 계속), overload: NAM 계산이 벅참 (웹·윈도우만) */
export type Meter = { peak: number; rms: number; clip: boolean; channel: number; channels: number; auDead?: boolean; overload?: boolean };

type Events = { onMeter: (m: Meter) => void; onRoute: (r: Route) => void };

export type OpenConfig = {
  namA?: string;
  liteA: boolean;
  namB?: string;
  liteB: boolean;
  ir?: string;
  /** AUv3 효과 id */
  au?: string;
  params: RigParams;
  record: boolean;
};

declare class PracticeToneModule extends NativeModule<Events> {
  checkIr(uri: string): Promise<IrCheck>;
  checkNam(uri: string): Promise<NamCheck>;
  route(): Route;
  /** 입력·출력 켜기 + 불러오기. record면 녹음 파일도 준비 */
  open(config: OpenConfig): Promise<{ a?: NamLoad; b?: NamLoad; ir?: IrCheck; au?: AuLoad; route: Route }>;
  /** 켜져 있는 동안 슬롯 바꾸기 (0 = A, 1 = B, uri 없음 = 비우기) */
  loadNam(slot: number, uri: string | null, lite: boolean): Promise<NamLoad>;
  loadIr(uri: string | null): Promise<IrCheck | { ok: true }>;
  set(params: RigParams): void;
  /** 🔌 설치된 AUv3 효과 목록 */
  listAudioUnits(): Promise<AuInfo[]>;
  /** 켜져 있는 동안 AUv3 효과 바꾸기 (null = 비우기) */
  loadAu(id: string | null): Promise<AuLoad>;
  /** 효과 앱 화면 띄우기. 닫으면 끝남 (노브 설정은 기억됨) */
  showAuView(): Promise<AuView>;
  startRecording(): void;
  /** 끄기. 녹음했으면 uri(file:// 주소)가 있음 */
  /** interrupted: 다른 앱·전화가 소리를 가져가서 녹음이 중간에 끊긴 적이 있는지 */
  stop(): Promise<{ uri?: string; clipped: boolean; interrupted?: boolean }>;
  /** 녹음 취소 (만들던 파일 지움) */
  release(): Promise<void>;
}

export default requireOptionalNativeModule<PracticeToneModule>('PracticeTone');
