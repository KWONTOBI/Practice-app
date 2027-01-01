// 📚 보관함: 음악(MP3 등)·NAM·IR 파일 목록, 종류별 폴더, 여러 개 달 수 있는 태그 (화면·저장소와 상관없는 순수 계산)
// - 파일 자체는 store.ts(휴대폰: 문서 폴더 Library/, 웹: 브라우저 저장소)가 보관, 여기는 목록(이름·폴더·태그)만
// - 태그는 종류와 상관없이 같이 씀 → '곡 이름' 태그 하나로 그 곡 연습에 쓴 MP3·NAM·IR을 한 번에 모아 봄
// 테스트: node src/library.test.ts

export const LIBRARY_KEY = 'practice-app/library/v1';

export const KINDS = ['mp3', 'nam', 'ir'] as const;
export type Kind = (typeof KINDS)[number];

export const MAX_NAME = 80;
export const MAX_TAG = 30;
export const MAX_TAGS_PER_ITEM = 20;

export type LibItem = {
  id: string;
  kind: Kind;
  /** 보이는 이름 (바꿀 수 있음) */
  name: string;
  /** null = 폴더 밖(맨 위) */
  folderId: string | null;
  tags: string[];
  addedAt: number;
  /** 저장소 안 파일 이름 (예: 'ir/abc.wav'). 휴대폰 앱 폴더 주소는 업데이트 때 바뀌어서 앞부분 없이 기억 */
  file: string;
  /** IR 길이(ms), IR 채널 수, NAM에 작은 모델이 들어 있는지 */
  ms?: number;
  channels?: number;
  slimmable?: boolean;
};

export type LibFolder = { id: string; kind: Kind; name: string };

export type Library = { items: LibItem[]; folders: LibFolder[]; tags: string[] };

export const EMPTY_LIBRARY: Library = { items: [], folders: [], tags: [] };

/** 파일 이름 끝(확장자)으로 종류 짐작. 모르면 null */
export function kindOfFile(name: string): Kind | null {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  if (ext === 'nam') return 'nam';
  if (['mp3', 'm4a', 'aac', 'wav', 'aif', 'aiff', 'flac', 'ogg', 'opus', 'webm', 'mp4', 'caf'].includes(ext)) return 'mp3';
  return null;
}

/** 확장자 (점 없이, 소문자). 저장할 때 원래 확장자를 붙여야 재생기가 알아봄 */
export function extOf(name: string): string {
  const m = /\.([a-z0-9]{1,5})$/i.exec(name.trim());
  return m ? m[1].toLowerCase() : '';
}

/** 이름 다듬기: 앞뒤 빈칸·줄바꿈 빼고 길이 제한. 빈 이름은 null */
export function cleanName(raw: string, max = MAX_NAME): string | null {
  const s = raw.replace(/[\r\n\t]+/g, ' ').trim().slice(0, max).trim();
  return s.length > 0 ? s : null;
}

/** 태그 다듬기: 앞의 # 빼기, 빈칸 하나로 */
export function cleanTag(raw: string): string | null {
  return cleanName(raw.trim().replace(/^#+/, '').replace(/\s+/g, ' '), MAX_TAG);
}

const sameTag = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

/** 이미 있는 태그면 그 모양 그대로 (대소문자가 달라도 같은 태그) */
function canonicalTag(lib: Library, tag: string): string {
  return lib.tags.find((t) => sameTag(t, tag)) ?? tag;
}

function uniqueTags(tags: readonly string[]): string[] {
  const out: string[] = [];
  for (const raw of tags) {
    const t = cleanTag(raw);
    if (t && !out.some((o) => sameTag(o, t))) out.push(t);
  }
  return out;
}

export function newId(now = Date.now()): string {
  return `${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// ---------- 저장값 읽기 (깨진 값은 빼고)
const isKind = (v: unknown): v is Kind => (KINDS as readonly unknown[]).includes(v);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

export function parseLibrary(raw: string | null): Library {
  if (!raw) return EMPTY_LIBRARY;
  let d: unknown;
  try {
    d = JSON.parse(raw);
  } catch {
    return EMPTY_LIBRARY;
  }
  if (typeof d !== 'object' || d === null) return EMPTY_LIBRARY;
  const o = d as Record<string, unknown>;
  const folders: LibFolder[] = [];
  for (const f of Array.isArray(o.folders) ? o.folders : []) {
    const r = (f ?? {}) as Record<string, unknown>;
    const id = str(r.id), name = cleanName(str(r.name) ?? '');
    if (id && name && isKind(r.kind) && !folders.some((x) => x.id === id)) folders.push({ id, kind: r.kind, name });
  }
  const tags = uniqueTags((Array.isArray(o.tags) ? o.tags : []).filter((t): t is string => typeof t === 'string'));
  const items: LibItem[] = [];
  for (const it of Array.isArray(o.items) ? o.items : []) {
    const r = (it ?? {}) as Record<string, unknown>;
    const id = str(r.id), name = cleanName(str(r.name) ?? ''), file = str(r.file);
    if (!id || !name || !file || !isKind(r.kind) || items.some((x) => x.id === id)) continue;
    const folder = folders.find((f) => f.id === r.folderId && f.kind === r.kind);
    const itemTags = uniqueTags((Array.isArray(r.tags) ? r.tags : []).filter((t): t is string => typeof t === 'string'))
      .slice(0, MAX_TAGS_PER_ITEM);
    for (const t of itemTags) if (!tags.some((x) => sameTag(x, t))) tags.push(t);
    const item: LibItem = {
      id, kind: r.kind, name, file, folderId: folder ? folder.id : null,
      tags: itemTags.map((t) => tags.find((x) => sameTag(x, t)) ?? t), addedAt: num(r.addedAt) ?? 0,
    };
    if (num(r.ms) !== undefined) item.ms = num(r.ms);
    if (num(r.channels) !== undefined) item.channels = num(r.channels);
    if (typeof r.slimmable === 'boolean') item.slimmable = r.slimmable;
    items.push(item);
  }
  return { items, folders, tags };
}

// ---------- 파일
export function addItem(lib: Library, item: LibItem): Library {
  const name = cleanName(item.name) ?? item.file;
  const folderId = lib.folders.some((f) => f.id === item.folderId && f.kind === item.kind) ? item.folderId : null;
  const next = withTags(lib, item.tags);
  const tags = uniqueTags(item.tags).slice(0, MAX_TAGS_PER_ITEM).map((t) => canonicalTag(next, t));
  return { ...next, items: [...lib.items.filter((i) => i.id !== item.id), { ...item, name, folderId, tags }] };
}

export function renameItem(lib: Library, id: string, raw: string): Library {
  const name = cleanName(raw);
  if (!name) return lib;
  return { ...lib, items: lib.items.map((i) => (i.id === id ? { ...i, name } : i)) };
}

/** 다른 종류의 폴더로는 못 옮김 (NAM을 IR 폴더에 넣지 않게) */
export function moveItem(lib: Library, id: string, folderId: string | null): Library {
  return {
    ...lib,
    items: lib.items.map((i) => {
      if (i.id !== id) return i;
      if (folderId !== null && !lib.folders.some((f) => f.id === folderId && f.kind === i.kind)) return i;
      return { ...i, folderId };
    }),
  };
}

/** 지우기. 지운 항목을 같이 돌려줌 (실제 파일도 지우라고) */
export function removeItem(lib: Library, id: string): { lib: Library; removed: LibItem | null } {
  const removed = lib.items.find((i) => i.id === id) ?? null;
  return { lib: { ...lib, items: lib.items.filter((i) => i.id !== id) }, removed };
}

// ---------- 폴더 (종류별)
export function addFolder(lib: Library, kind: Kind, raw: string, id = newId()): { lib: Library; id: string | null } {
  const name = cleanName(raw);
  if (!name) return { lib, id: null };
  // 같은 종류에 같은 이름 폴더가 있으면 그것을 씀
  const same = lib.folders.find((f) => f.kind === kind && f.name.toLocaleLowerCase() === name.toLocaleLowerCase());
  if (same) return { lib, id: same.id };
  return { lib: { ...lib, folders: [...lib.folders, { id, kind, name }] }, id };
}

export function renameFolder(lib: Library, id: string, raw: string): Library {
  const name = cleanName(raw);
  if (!name) return lib;
  return { ...lib, folders: lib.folders.map((f) => (f.id === id ? { ...f, name } : f)) };
}

/** 폴더 지우기: 안의 파일은 지우지 않고 맨 위로 꺼냄 */
export function removeFolder(lib: Library, id: string): Library {
  return {
    ...lib,
    folders: lib.folders.filter((f) => f.id !== id),
    items: lib.items.map((i) => (i.folderId === id ? { ...i, folderId: null } : i)),
  };
}

// ---------- 태그 (모든 종류가 같이 씀, 한 파일에 여러 개)
function withTags(lib: Library, raw: readonly string[]): Library {
  const add = uniqueTags(raw).filter((t) => !lib.tags.some((x) => sameTag(x, t)));
  return add.length ? { ...lib, tags: [...lib.tags, ...add] } : lib;
}

/** 새 태그 만들기 (아직 아무 파일에도 안 달았어도 목록에 남음) */
export function addTag(lib: Library, raw: string): { lib: Library; tag: string | null } {
  const t = cleanTag(raw);
  if (!t) return { lib, tag: null };
  const next = withTags(lib, [t]);
  return { lib: next, tag: canonicalTag(next, t) };
}

/** 파일에 태그 달기·떼기 (토글) */
export function toggleItemTag(lib: Library, id: string, raw: string): Library {
  const t = cleanTag(raw);
  if (!t) return lib;
  const next = withTags(lib, [t]);
  const tag = canonicalTag(next, t);
  return {
    ...next,
    items: next.items.map((i) => {
      if (i.id !== id) return i;
      const has = i.tags.some((x) => sameTag(x, tag));
      if (has) return { ...i, tags: i.tags.filter((x) => !sameTag(x, tag)) };
      if (i.tags.length >= MAX_TAGS_PER_ITEM) return i;
      return { ...i, tags: [...i.tags, tag] };
    }),
  };
}

/** 태그 이름 바꾸기 (모든 파일에 같이). 이미 있는 다른 태그 이름이면 둘을 합침 */
export function renameTag(lib: Library, from: string, raw: string): Library {
  const to = cleanTag(raw);
  if (!to || !lib.tags.some((x) => sameTag(x, from))) return lib;
  const existing = lib.tags.find((x) => sameTag(x, to) && !sameTag(x, from));
  const target = existing ?? to;
  const tags = existing ? lib.tags.filter((x) => !sameTag(x, from)) : lib.tags.map((x) => (sameTag(x, from) ? to : x));
  return {
    ...lib,
    tags,
    items: lib.items.map((i) => (i.tags.some((x) => sameTag(x, from)) ? { ...i, tags: uniqueTags(i.tags.map((x) => (sameTag(x, from) ? target : x))) } : i)),
  };
}

/** 태그 지우기 (파일은 그대로, 태그만 떼어짐) */
export function removeTag(lib: Library, tag: string): Library {
  return {
    ...lib,
    tags: lib.tags.filter((x) => !sameTag(x, tag)),
    items: lib.items.map((i) => (i.tags.some((x) => sameTag(x, tag)) ? { ...i, tags: i.tags.filter((x) => !sameTag(x, tag)) } : i)),
  };
}

// ---------- 보기
/** folder: 'all' = 폴더 상관없이, null = 폴더 밖 것만, 아니면 그 폴더. tag가 있으면 그 태그 단 것만. 새로 넣은 것이 위로 */
export function listItems(lib: Library, opts: { kind?: Kind; folder?: string | null | 'all'; tag?: string | null }): LibItem[] {
  const folder = opts.folder === undefined ? 'all' : opts.folder;
  return lib.items
    .filter((i) => (opts.kind ? i.kind === opts.kind : true))
    .filter((i) => (folder === 'all' ? true : i.folderId === folder))
    .filter((i) => (opts.tag ? i.tags.some((x) => sameTag(x, opts.tag as string)) : true))
    .sort((a, b) => b.addedAt - a.addedAt || a.name.localeCompare(b.name));
}

export function foldersOf(lib: Library, kind: Kind): LibFolder[] {
  return lib.folders.filter((f) => f.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
}

/** 태그별 파일 수 (종류별로). 태그 화면에 '음악 2 · NAM 1 · IR 1'처럼 보여 주기용 */
export function tagCounts(lib: Library, tag: string): Record<Kind, number> {
  const c: Record<Kind, number> = { mp3: 0, nam: 0, ir: 0 };
  for (const i of lib.items) if (i.tags.some((x) => sameTag(x, tag))) c[i.kind]++;
  return c;
}

export const findItem = (lib: Library, id: string | null | undefined) => (id ? lib.items.find((i) => i.id === id) ?? null : null);
