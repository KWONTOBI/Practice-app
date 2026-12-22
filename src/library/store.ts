// 📚 보관함 파일 저장 (휴대폰·아이패드·맥): 문서 폴더 Library/<종류>/<id>.<확장자>
// 문서 폴더는 기기가 정리할 때 지우지 않고, 앱을 껐다 켜도 그대로. 웹·윈도우는 store.web.ts
// 목록(이름·폴더·태그)은 AsyncStorage에 따로 (library.ts)
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { EMPTY_LIBRARY, LIBRARY_KEY, parseLibrary, type Kind, type LibItem, type Library } from './library';

export async function loadLibrary(): Promise<Library> {
  try {
    return parseLibrary(await AsyncStorage.getItem(LIBRARY_KEY));
  } catch {
    return EMPTY_LIBRARY;
  }
}

export async function saveLibrary(lib: Library): Promise<void> {
  await AsyncStorage.setItem(LIBRARY_KEY, JSON.stringify(lib));
}

/** 고른 파일(임시 주소)을 보관함 폴더로 복사. 돌려주는 값 = LibItem.file */
export async function storeFile(kind: Kind, id: string, ext: string, uri: string): Promise<string> {
  const dir = new Directory(Paths.document, 'Library', kind);
  dir.create({ intermediates: true, idempotent: true });
  const name = ext ? `${id}.${ext}` : id;
  const dest = new File(dir, name);
  if (dest.exists) dest.delete();
  await new File(uri).copy(dest);
  return `${kind}/${name}`;
}

/** 재생기·Rig 엔진에 넘길 주소 (file://…). 앱 폴더 주소는 업데이트 때 바뀔 수 있어서 쓸 때마다 만듦 */
export async function fileUri(item: LibItem): Promise<string> {
  return new File(Paths.document, 'Library', ...item.file.split('/')).uri;
}

export function deleteFile(item: LibItem): void {
  try {
    const f = new File(Paths.document, 'Library', ...item.file.split('/'));
    if (f.exists) f.delete();
  } catch {
    // 정리에 실패해도 앱 사용에는 지장 없음
  }
}
