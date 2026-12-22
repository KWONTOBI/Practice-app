// 🎸 Rig 네이티브 모듈 (아이폰·아이패드). 이 모듈이 없는 빌드(예전 개발용 빌드·Expo Go·안드로이드)에서는 null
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
};

export type Meter = { peak: number; rms: number; clip: boolean; channel: number; channels: number };

type Events = { onMeter: (m: Meter) => void; onRoute: (r: Route) => void };

export type OpenConfig = {
  namA?: string;
  liteA: boolean;
  namB?: string;
  liteB: boolean;
  ir?: string;
  params: RigParams;
  record: boolean;
};

declare class PracticeToneModule extends NativeModule<Events> {
  checkIr(uri: string): Promise<IrCheck>;
  checkNam(uri: string): Promise<NamCheck>;
  route(): Route;
  /** 입력·출력 켜기 + 불러오기. record면 녹음 파일도 준비 */
  open(config: OpenConfig): Promise<{ a?: NamLoad; b?: NamLoad; ir?: IrCheck; route: Route }>;
  /** 켜져 있는 동안 슬롯 바꾸기 (0 = A, 1 = B, uri 없음 = 비우기) */
  loadNam(slot: number, uri: string | null, lite: boolean): Promise<NamLoad>;
  loadIr(uri: string | null): Promise<IrCheck | { ok: true }>;
  set(params: RigParams): void;
  startRecording(): void;
  /** 끄기. 녹음했으면 uri(file:// 주소)가 있음 */
  /** interrupted: 다른 앱·전화가 소리를 가져가서 녹음이 중간에 끊긴 적이 있는지 */
  stop(): Promise<{ uri?: string; clipped: boolean; interrupted?: boolean }>;
  /** 녹음 취소 (만들던 파일 지움) */
  release(): Promise<void>;
}

export default requireOptionalNativeModule<PracticeToneModule>('PracticeTone');
