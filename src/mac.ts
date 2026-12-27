// 🖥 맥 (아이패드 앱을 애플 실리콘 맥에서 그대로 돌릴 때) 다른 점을 한곳에서: 맥인지 알기, 파일·폴더 고르기, 저장하기
// 맥에서는 Expo의 파일 창 대신 직접 만든 창을 씀 (까닭은 modules/practice-tone/ios/FilePicker.swift 맨 위)
// 아이폰·아이패드·안드로이드·웹에서는 ON_MAC이 false이고 예전 그대로
import * as DocumentPicker from 'expo-document-picker';
import Native from '../modules/practice-tone/src';

function ask(): boolean {
  try {
    return Native?.onMac?.() === true;
  } catch {
    return false;
  }
}
export const ON_MAC = ask();

/** 고른 파일. problem: 못 받아 온 까닭 (영어일 수 있음, 원인 찾기용. 그때 uri는 비어 있음) */
export type PickedFile = { uri: string; name: string; problem?: string };

function mac() {
  if (!Native?.pickFiles || !Native.pickFolder || !Native.saveFile) throw new Error('file windows are not in this build');
  return { files: () => Native!.pickFiles!(), folder: () => Native!.pickFolder!(), save: (uri: string) => Native!.saveFile!(uri) };
}

/** 파일 고르기. 취소하면 빈 목록. types는 맥에서는 안 봄: 못 쓰는 파일은 고른 뒤에 알려 줌 */
export async function pickFiles(types: string[], multiple = true): Promise<PickedFile[]> {
  if (ON_MAC) {
    const files = (await mac().files()).map((f) => ({ uri: f.uri ?? '', name: f.name, problem: f.uri ? undefined : f.problem ?? 'no file' }));
    return multiple ? files : files.slice(0, 1);
  }
  const res = await DocumentPicker.getDocumentAsync({ type: types, copyToCacheDirectory: true, multiple });
  return res.canceled ? [] : (res.assets ?? []).map((a) => ({ uri: a.uri, name: a.name }));
}

/** 🖥 맥에서만: 폴더 고르기 → 폴더 주소 (취소 = null) */
export const pickMacFolder = () => mac().folder();
/** 🖥 맥에서만: 이 파일을 어디에 저장할지 물어봄 → 저장했으면 true, 취소했으면 false */
export const saveMacFile = (uri: string) => mac().save(uri);
