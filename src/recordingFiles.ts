// 녹음 파일 다루기 (휴대폰·아이패드·맥). 웹·윈도우 앱은 recordingFiles.web.ts가 대신 쓰임.
import { Platform, Share } from 'react-native';
import { Directory, File, Paths } from 'expo-file-system';
import { pickFolder } from './backupFile';
import { currentFileUri } from './goals';
import { nameMaker, uniqueName, type ExportItem } from './recordingExport';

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

// ── 📦 내보내기 ─────────────────────────────────────────────
// 원래 녹음 파일은 이름이 'recording-1234.m4a' 같아서, 알아보기 쉬운 이름으로 임시 폴더에 복사한 뒤 내보냄

/** 임시 폴더 비우고 새로 만들기. 보낸 앱이 나중에 읽을 수 있어서, 끝났을 때가 아니라 다음에 내보낼 때 지움 */
function freshTemp(): Directory {
  const dir = new Directory(Paths.cache, 'export');
  if (dir.exists) dir.delete();
  dir.create();
  return dir;
}

async function namedCopy(temp: Directory, { uri }: ExportItem, name: string): Promise<File> {
  const src = new File(recordingFileUri(uri));
  const copy = new File(temp, `${name}.${/\.([a-z0-9]{2,4})$/i.exec(uri)?.[1] ?? 'm4a'}`);
  await src.copy(copy);
  return copy;
}

/**
 * 녹음 하나 내보내기. 아이폰·아이패드·맥: 공유 창(파일에 저장, 에어드롭, 카톡 등) / 안드로이드: 폴더를 골라 저장.
 * 저장했다고 알려 줘야 하면 true (아이폰 공유 창은 스스로 알려 줌), 취소했으면 false. 실패하면 오류를 던짐
 */
export async function exportRecording(item: ExportItem): Promise<boolean> {
  if (Platform.OS !== 'android') {
    const copy = await namedCopy(freshTemp(), item, item.name);
    await Share.share({ url: copy.uri });
    return false;
  }
  const folder = await pickFolder();
  if (!folder) return false;
  const temp = freshTemp();
  for (let n = 1; ; n++) {
    const copy = await namedCopy(temp, item, n === 1 ? item.name : `${item.name} (${n})`);
    try {
      await copy.copy(folder);
      return true;
    } catch (e) {
      copy.delete();
      if (n >= 50 || !/already exists/i.test(String(e))) throw e; // 같은 이름이 있으면 (2), (3)… 으로 다시
    }
  }
}

/**
 * 녹음 모두 내보내기: 고른 폴더 안에 새 폴더(folderName)를 만들어 하나씩 복사. 취소하면 null.
 * 몇 개가 안 되더라도 나머지는 계속 저장하고, 저장한 수를 돌려줌
 */
export async function exportRecordings(items: ExportItem[], folderName: string, onProgress: (done: number) => void): Promise<number | null> {
  const parent = await pickFolder();
  if (!parent) return null;
  // 같은 이름의 폴더가 있으면 (2). 안드로이드는 폴더를 만들 때 알아서 붙여 줌
  const name = Platform.OS === 'android' ? folderName : uniqueName(folderName, (x) => new Directory(parent, x).exists);
  const folder = parent.createDirectory(name);
  const temp = freshTemp();
  const nextName = nameMaker();
  let saved = 0;
  for (const [i, item] of items.entries()) {
    onProgress(i);
    try {
      const copy = await namedCopy(temp, item, nextName(item.name));
      try {
        await copy.copy(folder);
        saved++;
      } finally {
        copy.delete(); // 저장 공간을 두 배로 쓰지 않게 하나씩 바로 지움
      }
    } catch {
      // 파일이 없거나 복사가 안 됨 → 저장한 수에서 빠져서 화면에 알려 줌
    }
  }
  return saved;
}
