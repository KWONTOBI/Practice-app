// 웹·윈도우는 녹음하면서 바로 섞음 (webTap.ts). 폰은 mix.ts
import type { SongParts } from './backing';

export { TAP_SUPPORTED as MIX_SUPPORTED } from './webTap';
export type MixJob = { songs: SongParts[]; gain: number; endSec: number };
export async function mixIntoTake(_uri: string, _job: MixJob): Promise<void> {}
