// 1.1 나눔: 올릴 녹음 읽기 (웹·윈도우 앱). 휴대폰은 upload.ts.
// Blob 으로 올리면 storage-js 가 FormData 로 보내면서 contentType 을 무시해서, ArrayBuffer 로 바꿔 보냄.
import { readRecordingBlob } from '../recordingFiles';
import { audioKind, MAX_UPLOAD_BYTES, type AudioKind } from './rules';

export type UploadBody = { body: ArrayBuffer; kind: AudioKind; size: number };

export async function readRecording(uri: string): Promise<UploadBody> {
  const blob = await readRecordingBlob(uri).catch(() => null);
  if (!blob || blob.size === 0) throw new Error('recording_missing');
  if (blob.size > MAX_UPLOAD_BYTES) throw new Error('recording_too_big');
  // 브라우저가 알려 준 형식이 먼저, 없으면 주소의 확장자
  const kind = audioKind(blob.type) ?? audioKind(uri);
  if (!kind) throw new Error('unsupported_audio');
  const body = await blob.arrayBuffer();
  return { body, kind, size: body.byteLength };
}
