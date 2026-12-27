// 💾 백업 파일 저장하고 고르기 (휴대폰·아이패드·맥). 웹·윈도우 앱은 backupFile.web.ts가 대신 쓰임.
import { Platform, Share } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { MAX_BACKUP_BYTES } from './backup';
import { ON_MAC, pickFiles, pickMacFolder, saveMacFile } from './mac';

// 안드로이드 폴더 고르기 창이 '문서' 폴더에서 열리게
const ANDROID_DOCUMENTS = 'content://com.android.externalstorage.documents/document/primary%3ADocuments';

/** 폴더 고르기 창. 취소하면 null (아이폰은 이 창에서 새 폴더를 만들 수도 있음) */
export async function pickFolder(): Promise<Directory | null> {
  if (ON_MAC) {
    const uri = await pickMacFolder();
    return uri ? new Directory(uri) : null;
  }
  try {
    return await Directory.pickDirectoryAsync(Platform.OS === 'android' ? ANDROID_DOCUMENTS : undefined);
  } catch (e) {
    if (/cancel/i.test(String(e))) return null;
    throw e;
  }
}

/** 저장했으면 true, 취소했으면 false. 실패하면 오류를 던짐 */
export async function saveBackupFile(name: string, text: string): Promise<boolean> {
  if (Platform.OS === 'android') {
    const dir = await pickFolder();
    if (!dir) return false;
    await dir.createFile(name, 'application/json').write(text);
    return true;
  }
  const f = new File(Paths.cache, name);
  await f.write(text);
  // 맥: 어디에 둘지 고르는 창 (아이패드 앱의 공유 창은 맥에서 저장이 잘 안 된다는 보고가 있음)
  if (ON_MAC) return saveMacFile(f.uri);
  // 아이폰: 공유 창에서 '파일에 저장'이나 에어드롭을 고름
  const r = await Share.share({ url: f.uri });
  return r.action === Share.sharedAction;
}

/** 고른 파일의 글자. 취소하면 null, 백업이라기엔 너무 크면 빈 글자 */
export async function pickBackupFile(): Promise<string | null> {
  const [picked] = await pickFiles(['*/*'], false);
  if (!picked) return null;
  if (picked.problem) throw new Error(picked.problem);
  const f = new File(picked.uri);
  try {
    return f.size > MAX_BACKUP_BYTES ? '' : await f.text();
  } finally {
    try { f.delete(); } catch { /* 임시로 복사된 파일이라 못 지워도 괜찮음 */ }
  }
}
