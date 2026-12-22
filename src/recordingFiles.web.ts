// 웹·윈도우 앱의 녹음 보관함. 브라우저가 녹음을 잠깐 쓰는 주소(blob:)로만 주기 때문에,
// 앱을 껐다 켜도 남도록 브라우저 안 저장소(IndexedDB)에 소리 파일을 넣고 'idb:이름' 주소로 기억함.
const DB = 'practice-and-peace';
const STORE = 'recordings';
const PREFIX = 'idb:';
const live = new Map<string, string>(); // 'idb:이름' → 지금 재생할 수 있는 blob: 주소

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

export async function keepRecording(uri: string, goalId: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  const key = `${goalId}-${Date.now()}`;
  await run('readwrite', (s) => s.put(blob, key));
  // 브라우저가 저장 공간이 부족할 때 녹음을 지우지 않도록 부탁 (안 들어줘도 괜찮음)
  navigator.storage?.persist?.().catch(() => {});
  live.set(PREFIX + key, uri);
  return PREFIX + key;
}

export async function playableUri(uri: string): Promise<string> {
  if (!uri.startsWith(PREFIX)) return uri;
  const cached = live.get(uri);
  if (cached) return cached;
  const blob = await run<Blob | undefined>('readonly', (s) => s.get(uri.slice(PREFIX.length)));
  if (!blob) throw new Error('recording not found');
  const url = URL.createObjectURL(blob);
  live.set(uri, url);
  return url;
}

export function deleteRecording(uri?: string): void {
  if (!uri || !uri.startsWith(PREFIX)) return;
  const url = live.get(uri);
  if (url) URL.revokeObjectURL(url);
  live.delete(uri);
  run('readwrite', (s) => s.delete(uri.slice(PREFIX.length))).catch(() => {});
}

/** 1.1 나눔: 올릴 녹음 내용(Blob) 꺼내기. 'idb:' 주소면 IndexedDB 에서, 그 밖(blob:·http:)은 그 주소에서 읽음. 없으면 null */
export async function readRecordingBlob(uri: string): Promise<Blob | null> {
  if (uri.startsWith(PREFIX)) {
    const blob = await run<Blob | undefined>('readonly', (s) => s.get(uri.slice(PREFIX.length)));
    return blob ?? null;
  }
  const res = await fetch(uri);
  if (!res.ok) return null;
  return await res.blob();
}
