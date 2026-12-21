// 🎛 톤 (아이폰·안드로이드): 아직 없음. 개발용 빌드(네이티브 코드)로 바꾼 뒤 NAM·IR·AUv3와 함께 만들 예정.
// 지금은 웹·윈도우(live.web.ts)에서만 동작하고, 폰에서는 톤 버튼이 안 보임.
import type { IrError, ToneSettings } from './tone';

export const TONE_SUPPORTED = false;

export type PickResult = { ok: true; name: string; ms: number } | { ok: false; reason: IrError | 'notAudio' };
export type Preview = { set: (t: ToneSettings) => void; stop: () => void };
export type ToneTake = { uri: string; clipped: boolean };
export type ToneSession = { start: () => void; stop: () => Promise<ToneTake>; release: () => void };

const notYet = () => Promise.reject(new Error('tone is web-only for now'));

export const saveIrFile = (_uri: string, _name: string): Promise<PickResult> => notYet();
export const clearIrFile = (): Promise<void> => notYet();
export const startPreview = (_tone: ToneSettings, _onClip: () => void): Promise<Preview> => notYet();
export const openToneSession = (_tone: ToneSettings): Promise<ToneSession> => notYet();
