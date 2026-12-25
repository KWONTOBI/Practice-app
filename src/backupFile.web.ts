// 💾 백업 파일 저장하고 고르기 (웹·윈도우 앱): 저장은 내려받기, 고르기는 브라우저 파일 창
import * as DocumentPicker from 'expo-document-picker';
import { MAX_BACKUP_BYTES } from './backup';

/** 브라우저 내려받기 */
export function download(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000); // 바로 없애면 내려받기가 끊기는 브라우저가 있음
}

export async function saveBackupFile(name: string, text: string): Promise<boolean> {
  download(name, new Blob([text], { type: 'application/json' }));
  return true;
}

export async function pickBackupFile(): Promise<string | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true });
  const file = res.canceled ? null : res.assets?.[0]?.file;
  if (!file) return null;
  return file.size > MAX_BACKUP_BYTES ? '' : await file.text();
}
