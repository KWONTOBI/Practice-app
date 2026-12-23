// 녹음 파일 다루기 (휴대폰·아이패드·맥). 웹·윈도우 앱은 recordingFiles.web.ts가 대신 쓰임.
import { File, Paths } from 'expo-file-system';
import { currentFileUri } from './goals';

/** 저장해 둔 녹음 주소 → 지금 주소 (아이폰은 앱을 업데이트하면 앱 폴더 위치가 바뀜). 저장된 값은 고치지 않고 쓸 때만 바꿈 */
export const recordingFileUri = (uri: string) => currentFileUri(uri, Paths.document.uri);

/** 녹음이 끝난 파일을 계속 보관할 주소로 바꿈. 휴대폰은 이미 문서 폴더에 저장돼 있어서 그대로 씀 */
export async function keepRecording(uri: string, _goalId: string): Promise<string> {
  return uri;
}

/** 저장해 둔 녹음을 재생기에 넣을 수 있는 주소로 바꿈 */
export async function playableUri(uri: string): Promise<string> {
  return recordingFileUri(uri);
}

/** 녹음 파일 지우기. 목표를 삭제하거나 다시 녹음할 때, 안 쓰는 파일이 저장 공간을 차지하지 않게 */
export function deleteRecording(uri?: string): void {
  if (!uri) return;
  try {
    const file = new File(recordingFileUri(uri));
    if (file.exists) file.delete();
  } catch {
    // 파일 정리에 실패해도 앱 사용에는 지장 없으니 조용히 넘어감
  }
}

/** 1.1 나눔: 웹에서 올릴 녹음 내용을 꺼냄. 휴대폰은 파일을 직접 읽어서(src/sharing/upload.ts) 쓰지 않음 → 항상 null */
export async function readRecordingBlob(_uri: string): Promise<Blob | null> {
  return null;
}
