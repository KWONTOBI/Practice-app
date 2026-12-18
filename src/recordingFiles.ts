// 녹음 파일 지우기. 목표를 삭제하거나 다시 녹음할 때, 안 쓰는 파일이 폰 저장 공간을 차지하지 않게.
import { Platform } from 'react-native';
import { File } from 'expo-file-system';

export function deleteRecording(uri?: string): void {
  if (!uri || Platform.OS === 'web') return; // 웹은 녹음 파일을 만들지 않음
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // 파일 정리에 실패해도 앱 사용에는 지장 없으니 조용히 넘어감
  }
}
