// 🎛 톤 네이티브 모듈 (아이폰·아이패드). 이 모듈이 없는 빌드(예전 개발용 빌드·Expo Go·안드로이드)에서는 null
import { requireOptionalNativeModule, type NativeModule } from 'expo';

export type IrCheck = { ok: true; ms: number } | { ok: false; reason: 'empty' | 'tooLong' | 'silent' | 'notAudio' };

type Events = { onClip: () => void };

declare class PracticeToneModule extends NativeModule<Events> {
  /** 고른 IR 파일(file:// 주소)을 검사하고, 괜찮으면 보관 */
  saveIr(uri: string): Promise<IrCheck>;
  clearIr(): Promise<void>;
  /** 마이크·이어폰 켜기. record면 녹음 파일도 준비 */
  open(mix: number, levelDb: number, monitor: boolean, record: boolean): Promise<void>;
  set(mix: number, levelDb: number, monitor: boolean): void;
  startRecording(): void;
  /** 끄기. 녹음했으면 uri(file:// 주소)가 있음 */
  stop(): Promise<{ uri?: string; clipped: boolean }>;
  /** 녹음 취소 (만들던 파일 지움) */
  release(): Promise<void>;
}

export default requireOptionalNativeModule<PracticeToneModule>('PracticeTone');
