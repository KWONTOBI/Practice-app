// 📚 보관함 상태: 플레이어(음악)와 Rig(NAM·IR)가 같이 씀. 바뀔 때마다 저장 → 앱을 껐다 켜도 그대로
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { addItem, EMPTY_LIBRARY, extOf, newId, removeItem, type Kind, type LibItem, type Library } from './library';
import { deleteFile, fileUri, loadLibrary, saveLibrary, storeFile } from './store';
import { checkIrFile, checkNamFile, checkSongFile, TONE_SUPPORTED } from '../tone/live';

/** 넣지 못한 이유: IR (empty / tooLong / silent / notAudio), NAM (notNam / channels), 노래 (notSong / locked), 복사 실패 (copy) */
/** detail: 실패한 진짜 이유 (영어, 원인 찾기용) */
export type ImportResult = { ok: true; item: LibItem } | { ok: false; reason: string; detail?: string };

type Ctx = {
  lib: Library;
  ready: boolean;
  /** 고른 파일을 검사하고 보관함에 넣기 */
  importFile: (kind: Kind, asset: { uri: string; name: string }, folderId: string | null) => Promise<ImportResult>;
  /** 목록 바꾸기 (이름·폴더·태그) */
  update: (fn: (lib: Library) => Library) => void;
  /** 파일까지 지우기 */
  remove: (id: string) => void;
  uriOf: (item: LibItem) => Promise<string>;
};

const LibraryContext = createContext<Ctx | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const [lib, setLib] = useState<Library>(EMPTY_LIBRARY);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadLibrary().then((l) => { setLib(l); setReady(true); });
  }, []);
  useEffect(() => {
    if (ready) saveLibrary(lib).catch(() => {});
  }, [lib, ready]);

  const update = useCallback((fn: (l: Library) => Library) => setLib((l) => fn(l)), []);

  const importFile = useCallback(async (kind: Kind, asset: { uri: string; name: string }, folderId: string | null): Promise<ImportResult> => {
    const extra: Partial<LibItem> = {};
    // 검사 (이 빌드에 Rig가 없으면 검사 없이 보관만)
    if (kind === 'ir' && TONE_SUPPORTED) {
      const r = await checkIrFile(asset.uri).catch(() => ({ ok: false as const, reason: 'notAudio' as const }));
      if (!r.ok) return r;
      extra.ms = r.ms;
      extra.channels = r.channels;
    } else if (kind === 'nam' && TONE_SUPPORTED) {
      const r = await checkNamFile(asset.uri).catch((e: unknown) => ({ ok: false as const, reason: 'notNam' as const, detail: e instanceof Error ? e.message : String(e) }));
      if (!r.ok) return r;
      extra.slimmable = r.slimmable;
    } else if (kind === 'mp3') {
      // 못 여는 파일을 넣어 두면 재생을 눌러도 아무 일이 없어서 까닭을 알 수 없음
      const r = await checkSongFile(asset.uri);
      if (!r.ok) return r;
    }
    const id = newId();
    let file: string;
    try {
      file = await storeFile(kind, id, extOf(asset.name) || (kind === 'nam' ? 'nam' : ''), asset.uri);
    } catch (e) {
      return { ok: false, reason: 'copy', detail: e instanceof Error ? e.message : String(e) };
    }
    // 이름: 확장자는 빼고 보여 줌
    const name = asset.name.replace(/\.[a-z0-9]{1,5}$/i, '') || asset.name;
    const item: LibItem = { id, kind, name, folderId, tags: [], addedAt: Date.now(), file, ...extra };
    setLib((l) => addItem(l, item));
    return { ok: true, item };
  }, []);

  const remove = useCallback((id: string) => {
    const { removed } = removeItem(lib, id);
    if (removed) deleteFile(removed);
    setLib((l) => removeItem(l, id).lib);
  }, [lib]);

  const value = useMemo(() => ({ lib, ready, importFile, update, remove, uriOf: fileUri }), [lib, ready, importFile, update, remove]);
  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): Ctx {
  const c = useContext(LibraryContext);
  if (!c) throw new Error('useLibrary must be inside LibraryProvider');
  return c;
}
