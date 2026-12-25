// 📦 녹음 내보내기: 파일 이름 짓기, 다시 넣을 때 목표와 짝짓기 (계산만). 테스트: node src/goals.test.ts
// 실제로 저장하는 일은 recordingFiles.ts(휴대폰)·recordingFiles.web.ts(웹·윈도우)가 함

/** 내보낼 녹음 하나: 녹음 주소와 파일 이름(확장자 빼고), 다시 넣을 때 쓸 목표 번호와 길이(초) */
export type ExportItem = { uri: string; name: string; id: string; sec?: number };

/** 목표 → 파일 이름. '2026-12-25 제목'. 파일 이름에 못 쓰는 글자(/ : ? 등)는 -로 바꿈 */
export function exportName(goal: { date: string; title: string }): string {
  return `${goal.date} ${goal.title}`
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/[\ud800-\udbff]$/, '') // 제목이 60자에서 잘리며 반쪽만 남은 이모지
    .replace(/\s+/g, ' ').trim();
}

/** 이미 쓴 이름이면 뒤에 (2), (3)… 을 붙임. 대문자·소문자만 다른 이름도 같은 이름으로 봄 (아이폰·윈도우가 그럼) */
export function uniqueName(name: string, taken: (name: string) => boolean): string {
  let out = name;
  for (let n = 2; taken(out); n++) out = `${name} (${n})`;
  return out;
}

/** 여러 개를 내보낼 때: 부를 때마다 겹치지 않는 이름을 줌 */
export function nameMaker(): (name: string) => string {
  const used = new Set<string>();
  return (name) => {
    const out = uniqueName(name, (x) => used.has(x.toLowerCase()));
    used.add(out.toLowerCase());
    return out;
  };
}

/** 모두 내보낼 때 만드는 폴더 이름 */
const FOLDER = 'Practice and peace ';
export const exportFolder = (day: string) => `${FOLDER}${day}`;

// ── 📥 다시 넣기 ────────────────────────────────────────────

/** 모두 내보낼 때 같이 저장하는 목록 파일: 어느 녹음이 어느 목표 것인지 (제목이 같거나 나중에 바뀌어도 짝을 찾게) */
export const INDEX_NAME = 'recordings.json';
export type IndexRow = { file: string; goal: string; sec?: number };
export const makeIndex = (files: IndexRow[]) => JSON.stringify({ app: 'practice-and-peace', v: 1, files });

function readIndex(raw: string | null): IndexRow[] {
  try {
    const d = JSON.parse((raw ?? '').replace(/^\uFEFF/, '')) as { app?: unknown; files?: unknown } | null;
    if (d?.app !== 'practice-and-peace' || !Array.isArray(d.files)) return [];
    return (d.files as (Partial<IndexRow> | null)[]).flatMap((x) =>
      (typeof x?.file === 'string' && typeof x.goal === 'string'
        ? [{ file: x.file, goal: x.goal, ...(typeof x.sec === 'number' && x.sec >= 1 && x.sec < 86400 ? { sec: x.sec } : {}) }] : []));
  } catch {
    return []; // 목록이 없거나 깨졌으면 파일 이름으로만 찾음
  }
}

const AUDIO = /\.(m4a|mp4|webm)$/i;
export const isRecordingFile = (name: string) => AUDIO.test(name) && !name.startsWith('.');
/** 고른 폴더 안에서 같이 살펴볼 폴더: 내보낼 때 만든 폴더의 바깥 폴더를 골라도 찾게. 새 것부터 */
export const exportedFolders = (names: string[]) => names.filter((n) => n.startsWith(FOLDER)).sort().reverse();

// 맥·아이클라우드를 거치면 한글이 자음·모음으로 나뉜 채(NFD) 올 수 있어서 합치고, 대문자·소문자 차이도 무시
const same = (s: string) => s.normalize('NFC').toLowerCase();

export type Match = { file: string; goal: string; sec?: number };
/** 폴더의 녹음 파일 → 목표 번호. 확실하지 않으면(같은 날 같은 제목이 여럿인데 목록이 없음) 짝짓지 않고 unknown으로 */
export function matchRecordings(files: string[], index: string | null, goals: { id: string; date: string; title: string }[]): { matches: Match[]; unknown: string[] } {
  const ids = new Set(goals.map((g) => g.id));
  const rows = new Map(readIndex(index).map((x) => [same(x.file), x]));
  const byName = new Map<string, string[]>();
  for (const g of goals) {
    const k = same(exportName(g));
    byName.set(k, [...(byName.get(k) ?? []), g.id]);
  }
  const matches: Match[] = [], unknown: string[] = [];
  for (const file of files.filter(isRecordingFile)) {
    const row = rows.get(same(file));
    if (row) {
      if (ids.has(row.goal)) matches.push({ file, goal: row.goal, ...(row.sec ? { sec: row.sec } : {}) });
      else unknown.push(file); // 목록에는 있는데 이 폰에 없는 목표
      continue;
    }
    const base = same(file.replace(AUDIO, ''));
    // 이름 그대로 먼저, 없으면 뒤에 붙은 (2)를 떼고. 공유·내려받기를 거치면 (1)이 붙기도 함
    const found = byName.get(base) ?? byName.get(base.replace(/ ?\(\d+\)$/, '')) ?? [];
    if (found.length === 1) matches.push({ file, goal: found[0] });
    else unknown.push(file);
  }
  return { matches, unknown };
}

/** 다시 넣은 결과. added: 넣은 수, had: 이미 녹음이 있던 목표 수, unknown: 맞는 목표가 없는 파일 수, failed: 읽지 못한 수 */
export type ImportResult = { added: number; had: number; unknown: number; failed: number };
export type ImportGoal = { id: string; date: string; title: string; recordingUri?: string };
/** 폴더 하나: 파일 이름들, 목록 파일 내용, 파일 하나를 앱 안에 저장하고 새 주소를 주는 함수 */
export type ImportFolder = { files: string[]; index: string | null; keep: (file: string, goalId: string) => Promise<string> };

/** 폴더들을 차례로 보며 녹음이 없는 목표에만 넣음. 하나가 안 되더라도 나머지는 계속 */
export async function importFolders(folders: ImportFolder[], goals: ImportGoal[], attach: (goalId: string, uri: string, sec?: number) => void,
  onProgress: (done: number, total: number) => void): Promise<ImportResult> {
  const plans = folders.map((f) => ({ ...matchRecordings(f.files, f.index, goals), keep: f.keep }));
  const todo = plans.flatMap(({ matches, keep }) => matches.map((m) => ({ ...m, keep })));
  const already = new Set(goals.filter((g) => g.recordingUri).map((g) => g.id));
  const added = new Set<string>(), had = new Set<string>(), failed = new Set<string>();
  for (const [i, m] of todo.entries()) {
    onProgress(i, todo.length);
    if (already.has(m.goal)) had.add(m.goal);
    if (already.has(m.goal) || added.has(m.goal)) continue;
    try {
      attach(m.goal, await m.keep(m.file, m.goal), m.sec);
      added.add(m.goal);
      failed.delete(m.goal);
    } catch {
      failed.add(m.goal); // 다른 폴더에 같은 녹음이 있으면 그걸로 다시 해 봄
    }
  }
  return { added: added.size, had: had.size, unknown: new Set(plans.flatMap((p) => p.unknown.map(same))).size, failed: failed.size };
}
