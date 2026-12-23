// 1.1 나눔: 올릴 녹음 읽기 (휴대폰·아이패드·맥). 웹·윈도우 앱은 upload.web.ts 가 대신 쓰임.
// Blob 으로 올리면 storage-js 가 FormData 로 보내면서 contentType 을 무시해서, 둘 다 ArrayBuffer 로 보냄.
import { File } from 'expo-file-system';
import { recordingFileUri } from '../recordingFiles';
import { audioKind, MAX_UPLOAD_BYTES, type AudioKind } from './rules';

export type UploadBody = { body: ArrayBuffer; kind: AudioKind; size: number };

export async function readRecording(uri: string): Promise<UploadBody> {
  let f: File;
  try {
    f = new File(recordingFileUri(uri));
  } catch {
    throw new Error('recording_missing'); // 주소가 이상함
  }
  // 크기 0 = 파일이 없거나 읽을 수 없음
  if (!f.exists || !(f.size > 0)) throw new Error('recording_missing');
  if (f.size > MAX_UPLOAD_BYTES) throw new Error('recording_too_big');
  const kind = audioKind(uri) ?? { ext: 'm4a', mime: 'audio/mp4' }; // 휴대폰 녹음은 m4a
  // 참고: 16MB면 다리(bridge)로 약 21MB가 오가요. 1.1에서는 받아들임
  const body = await f.arrayBuffer();
  return { body, kind, size: body.byteLength };
}
