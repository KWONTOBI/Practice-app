// 앱이 직접 만든 소리(WAV)를 임시 파일로 저장하고 재생기에 넣을 주소(uri)를 돌려줌.
// 휴대폰: 캐시 폴더 파일 / 웹: 브라우저 메모리(Blob) 주소. 이전 파일은 지워서 쌓이지 않게.
import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';
import { encodeWav } from './dsp';

const previous = new Map<string, string>();

function cleanup(uri: string | undefined) {
  if (!uri) return;
  try {
    if (Platform.OS === 'web') URL.revokeObjectURL(uri);
    else {
      const f = new File(uri);
      if (f.exists) f.delete();
    }
  } catch {
    // 지우기 실패는 무시 (캐시라서 기기가 나중에 정리함)
  }
}

/** name: 용도별 이름 (예: 'metronome', 'ref-tone'). 같은 이름의 옛 파일은 정리됨 */
export function writeTempWav(name: string, samples: ArrayLike<number>, sampleRate: number): string {
  const bytes = encodeWav(samples, sampleRate);
  let uri: string;
  if (Platform.OS === 'web') {
    uri = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'audio/wav' }));
  } else {
    // 이름을 매번 바꿔야 재생기가 옛 소리를 다시 쓰지 않음
    const f = new File(Paths.cache, `${name}-${Date.now()}.wav`);
    f.create({ overwrite: true });
    f.writeSync(bytes);
    uri = f.uri;
  }
  cleanup(previous.get(name));
  previous.set(name, uri);
  return uri;
}
