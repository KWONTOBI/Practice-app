// 🎧 폰·아이패드: 녹음이 끝난 뒤 노래를 녹음 파일에 섞기 (modules/practice-tone 의 mixBacking)
// 녹음은 먼저 그대로 저장돼 있고, 다 섞은 새 파일로 한 번에 바꿔치기함 → 섞다가 실패해도 녹음은 남음
// 웹·윈도우는 녹음하면서 바로 섞어서(webTap.ts) 이 파일을 쓰지 않음 (mix.web.ts)
import Native from '../../modules/practice-tone/src';
import { recordingFileUri } from '../recordingFiles';
import { flatParts, type SongParts } from './backing';

/** 노래를 섞을 수 있는 빌드인지 (예전 빌드에는 없음) */
export const MIX_SUPPORTED = typeof Native?.mixBacking === 'function';

export type MixJob = {
  songs: SongParts[];
  gain: number;
  /** 0보다 크면: 녹음의 끝이 이 시각(초). 시작한 순간을 정확히 모르는 녹음기(안드로이드)는 끝에 맞춤 */
  endSec: number;
};

/** 녹음 파일에 노래를 섞음 (주소는 그대로). 실패하면 오류 */
export async function mixIntoTake(uri: string, job: MixJob): Promise<void> {
  const take = recordingFileUri(uri);
  for (const [i, { uri: song, parts }] of job.songs.entries()) {
    // 두 번째 노래부터는 이미 섞은 파일이라 길이로 끝을 맞추지 않음
    await Native!.mixBacking!(take, song, flatParts(parts), job.gain, i === 0 ? job.endSec : 0);
  }
}
