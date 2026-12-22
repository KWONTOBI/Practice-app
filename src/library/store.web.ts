// 📚 보관함 파일 저장 (웹·윈도우): 브라우저 안 저장소(IndexedDB)에 파일을 통째로. 앱을 껐다 켜도 남음
// 목록(이름·폴더·태그)은 AsyncStorage(브라우저 localStorage)에 따로 (library.ts)
import AsyncStorage from '@react-native-async-storage/async-storage';
import { EMPTY_LIBRARY, LIBRARY_KEY, parseLibrary, type Kind, type LibItem, type Library } from './library';

const DB = 'practice-and-peace-library';
const STORE = 'files';
const live = new Map<string, string>(); // item.file → 지금 쓸 수 있는 blob: 주소

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const req = work(db.transaction(STORE, mode).objectStore(STORE));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  } finally {
    db.close();
  }
}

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

export async function storeFile(kind: Kind, id: string, ext: string, uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  const key = `${kind}/${ext ? `${id}.${ext}` : id}`;
  await run('readwrite', (s) => s.put(blob, key));
  navigator.storage?.persist?.().catch(() => {}); // 저장 공간이 부족해도 지우지 말라고 부탁 (안 들어줘도 괜찮음)
  return key;
}

export async function fileUri(item: LibItem): Promise<string> {
  const cached = live.get(item.file);
  if (cached) return cached;
  const blob = await run<Blob | undefined>('readonly', (s) => s.get(item.file));
  if (!blob) throw new Error('file not found');
  const url = URL.createObjectURL(blob);
  live.set(item.file, url);
  return url;
}

export function deleteFile(item: LibItem): void {
  const url = live.get(item.file);
  if (url) URL.revokeObjectURL(url);
  live.delete(item.file);
  run('readwrite', (s) => s.delete(item.file)).catch(() => {});
}
