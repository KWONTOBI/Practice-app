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
  /** names: 채널마다의 이름 (아이폰·맥만), auto: 자동·모두 섞기가 듣는 채널 (0 = 1번. 아이폰·맥만) */
  input: { type: PortType; name: string; channels: number; names?: string[]; auto?: number[] };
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
  /** 🎛 기본 이펙터 (src/tone/fx.ts의 fxValues. 순서는 C++ FxParam과 같음) */
  fx: number[];
};

/** 🔌 USB 직접 연결: 스위치, 인터페이스가 꽂혀 있는지, 지금 상태, 안 된 까닭(영어)
 *  off 꺼짐 · idle 소리를 켜면 연결 · none 꽂힌 것 없음 · ask 허락 기다림 · denied 거절 · on 연결됨 · failed 안 됨 · back 쓰다가 껐음
 *  volume/volumeMax 폰의 미디어 볼륨, quiet 폰 볼륨이 작아서 인터페이스 소리가 거의 안 들림 (직접 연결 중에는 폰 볼륨이 안 걸려서 늘 false) */
export type UsbDirect = { on: boolean; present: boolean; state: 'off' | 'idle' | 'none' | 'ask' | 'denied' | 'on' | 'failed' | 'back'; detail: string; volume?: number; volumeMax?: number; quiet?: boolean };

/** auDead: AUv3 효과 앱이 멈춤 (원래 소리로 계속), overload: NAM 계산이 벅참 (웹·윈도우·안드로이드만)
 * load: 소리 계산이 벅찬 정도 (1 = 겨우 따라감), breaks: 켠 뒤로 소리가 끊긴 횟수 (안드로이드만)
 * howl: 내 소리가 되돌아와 끝없이 커져서(또는 너무 커서) 내 소리를 꺼 둠. 다시 켜거나 입력 채널을 바꾸면 풀림 (폰·맥만)
 * auIn·auOut·auError: 효과에 들어간·나온 소리 크기와 마지막 오류 번호 (아이폰만, 소리가 안 나는 까닭 찾기용) */
export type Meter = {
  peak: number; rms: number; clip: boolean; channel: number; channels: number;
  auDead?: boolean; auIn?: number; auOut?: number; auError?: number; overload?: boolean; howl?: boolean;
  load?: number; breaks?: number;
  /** 자동이 듣는 채널은 조용한데 이 채널(0 = 1번)에서 소리가 남. 없으면 -1 */
  other?: number;
};

/** away: 나가 있던 초, heard: 그동안 소리를 받은 초, gap: 앱이 통째로 멈춰 있던 가장 긴 초, problem: 마지막 문제 (영어) */
export type AwayInfo = { away: number; heard: number; gap: number; problem: string };

type Events = { onMeter: (m: Meter) => void; onRoute: (r: Route) => void };

export type OpenConfig = {
  namA?: string;
  liteA: boolean;
  namB?: string;
  liteB: boolean;
  ir?: string;
  /** AUv3 효과 id */
  au?: string;
  /** 켜져 있는 동안 보일 알림 글 (안드로이드만) */
  notice?: string;
  params: RigParams;
};

declare class PracticeToneModule extends NativeModule<Events> {
  checkIr(uri: string): Promise<IrCheck>;
  checkNam(uri: string): Promise<NamCheck>;
  route(): Route;
  /** 입력·출력 켜기 + 불러오기. stop까지 계속 소리가 남 */
  open(config: OpenConfig): Promise<{ a?: NamLoad; b?: NamLoad; ir?: IrCheck; au?: AuLoad; route: Route }>;
  /** 켜져 있는 동안 슬롯 바꾸기 (0 = A, 1 = B, uri 없음 = 비우기) */
  loadNam(slot: number, uri: string | null, lite: boolean): Promise<NamLoad>;
  loadIr(uri: string | null): Promise<IrCheck | { ok: true }>;
  set(params: RigParams): void;
  /** 🎤 튜너가 Rig의 생소리를 같이 듣기 (예전 빌드에는 없음) */
  tapInput?(on: boolean): void;
  /** 쌓인 소리 꺼내기: float32 [샘플레이트, 소리…] */
  readInput?(): Uint8Array;
  /** 마지막으로 다른 앱을 보고 온 동안의 기록 (아이폰만. 일부러 쉬었으면 null) */
  awayInfo?(): AwayInfo | null;
  /** 🎵 노래로 쓸 수 있는 파일인지 (애플 기기만). locked = 복사 방지가 걸린 노래 */
  checkSong?(uri: string): Promise<{ ok: true } | { ok: false; reason: 'locked' | 'notSong'; detail?: string }>;
  /** 🖥 아이패드 앱이 맥에서 돌고 있는지 */
  onMac?(): boolean;
  /** 🖥 파일 고르기 (취소 = 빈 목록) / 폴더 고르기 (취소 = null) / 파일을 어디에 둘지 고르기 → 저장했는지 */
  pickFiles?(): Promise<{ name: string; uri?: string; problem?: string }[]>;
  pickFolder?(): Promise<string | null>;
  saveFile?(uri: string): Promise<boolean>;
  /** 앱 버전 (빌드 번호) */
  appVersion?(): string;
  /** 소리가 끊기는 까닭 찾기용 한 줄 (영어, 안드로이드만) */
  health?(): string;
  /** 🔌 USB 직접 연결 (시험 중, 안드로이드만. 쓸 수 없는 폰이면 null) */
  usbDirect?(): UsbDirect | null;
  setUsbDirect?(on: boolean): Promise<void>;
  /** 🧪 (시험판) 원래 방식을 여는 일곱 가지 방법 */
  trial?(n: number): Promise<void>;
  /** 🎵 expo-audio 재생기를 알려 줌: USB 직접 연결 중에도 노래·메트로놈이 인터페이스로 나가게 (안드로이드만) */
  attachPlayer?(player: object): void;
  /** 🔌 설치된 AUv3 효과 목록 */
  listAudioUnits(): Promise<AuInfo[]>;
  /** 켜져 있는 동안 AUv3 효과 바꾸기 (null = 비우기) */
  loadAu(id: string | null): Promise<AuLoad>;
  /** 🎛 기본 이펙터 설정값 개수 (예전 빌드에는 없음) */
  fxCount?(): number;
  /** 🎚 내 톤: 효과의 노브 설정을 톤(key)마다 기억 / 되돌리기 / 지우기 (아이폰·아이패드만). key는 영문 소문자·숫자·- 만 */
  keepAuTone?(id: string, key: string): Promise<void>;
  applyAuTone?(id: string, key: string): Promise<void>;
  dropAuTone?(key: string): Promise<void>;
  /** 효과 앱 화면 띄우기. 닫으면 끝남 (노브 설정은 기억됨) */
  showAuView(): Promise<AuView>;
  /** 켜진 채로 녹음 파일 준비 (startRecording으로 바로 시작). dry = 효과를 거치지 않은 소리로 */
  prepareRecording(dry: boolean): Promise<void>;
  startRecording(): void;
  /** 녹음 끝 (소리는 계속 남). keep이면 uri(file:// 주소)를 돌려주고, 아니면 파일을 지움
   * interrupted: 다른 앱·전화가 소리를 가져가서 녹음이 중간에 끊긴 적이 있는지
   * gap: 파일에 빠진 자리가 있는지 (안드로이드만 따로 알려 줌. 아이폰은 interrupted와 같음, 예전 빌드에는 없음)
   * overload: 녹음하는 동안 계산이 벅차서 끊겼을 수 있음 (안드로이드만) */
  finishRecording(keep: boolean): Promise<{ uri?: string; clipped: boolean; interrupted?: boolean; gap?: boolean; overload?: boolean }>;
  /** 🎧 녹음(take)에 노래들(songs)을 섞어 같은 주소에 다시 저장 (예전 빌드에는 없음). 실패하면 녹음은 그대로 두고 오류.
   *  parts: 노래마다 [녹음의 몇 초에, 노래의 몇 초부터, 몇 초 동안, 빠르기] × n. endSec > 0 이면 parts의 시계에서 녹음이 끝난 시각 */
  mixBacking?(take: string, songs: string[], parts: number[][], gain: number, endSec: number): Promise<void>;
  /** 🎙 녹음하는 동안 화면이 저절로 꺼지지 않게 (예전 빌드에는 없음) */
  keepAwake?(on: boolean): void;
  /** 잠깐 멈춤 / 다시 이어 감 (다른 앱을 보는 동안 오래 조용할 때). 불러온 것은 그대로 */
  pause(): Promise<void>;
  resume(): Promise<void>;
  /** 끄기 */
  stop(): Promise<void>;
}

export default requireOptionalNativeModule<PracticeToneModule>('PracticeTone');
