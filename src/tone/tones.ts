// 🎚 내 톤: Rig의 앰프(NAM)·캐비닛(IR)·이펙트·음량을 이름 붙여 저장하고 한 번에 바꾸기 (화면·소리 장치와 상관없는 순수 계산)
// - 파일은 복사하지 않고 보관함의 id와 이름만 기억. 파일을 지웠다가 같은 이름으로 다시 넣거나 새 폰에서 되살려도 이름으로 다시 찾음
// - 외부 이펙트(AUv3)의 노브 설정은 아이폰 쪽 파일에 톤마다 따로 기억 (live.ts의 auTone)
// 테스트: node src/tone.test.ts
import { DEFAULT_AU, parseRig, type NamSlot, type RigSettings } from './rig.ts';
import { cleanName, findItem, type Kind, type Library } from '../library/library.ts';

export const TONES_KEY = 'practice-app/tones/v1';
export const MAX_TONES = 50;
export const MAX_TONE_NAME = 30;

/** 톤마다 다른 값. 입력 채널·소리 켜기·녹음 방식은 장비와 상황에 따른 것이라 톤을 바꿔도 그대로 */
export type ToneRig = Pick<RigSettings, 'namA' | 'namB' | 'namOn' | 'namMix' | 'irId' | 'irOn' | 'irMix' | 'inputGainDb' | 'levelDb' | 'au' | 'fx'>;
/** 저장할 때의 파일 이름 (보관함에서 못 찾을 때 이름으로 다시 찾고, 없으면 무엇이 없는지 알려 줌) */
type ToneFiles = { namA?: string; namB?: string; ir?: string };
export type Tone = { id: string; name: string; rig: ToneRig; files: ToneFiles };
/** before: 톤을 바꾸기 바로 전의 소리 (저장하지 않고 만지던 소리를 잃지 않게). from = 그때 골라져 있던 톤 */
export type Tones = { list: Tone[]; before: (Tone & { from: string | null }) | null };
export const NO_TONES: Tones = { list: [], before: null };

export const cleanToneName = (raw: string) => cleanName(raw, MAX_TONE_NAME);
/** 톤 id는 아이폰 쪽 파일 이름으로도 쓰여서 이 글자만 */
const TONE_ID = /^[a-z0-9-]{1,64}$/;
export const isToneId = (v: unknown): v is string => typeof v === 'string' && TONE_ID.test(v);

function toneRig(r: RigSettings): ToneRig {
  const { namA, namB, namOn, namMix, irId, irOn, irMix, inputGainDb, levelDb, au, fx } = r;
  return { namA, namB, namOn, namMix, irId, irOn, irMix, inputGainDb, levelDb, au, fx };
}

/** 지금 Rig 소리로 톤 만들기 */
export function makeTone(rig: RigSettings, lib: Library, id: string, name: string): Tone {
  const files: ToneFiles = {};
  const [a, b, ir] = [findItem(lib, rig.namA.id), findItem(lib, rig.namB.id), findItem(lib, rig.irId)];
  if (a) files.namA = a.name;
  if (b) files.namB = b.name;
  if (ir) files.ir = ir.name;
  return { id, name, rig: toneRig(rig), files };
}

// ---------- 저장값 읽기 (깨진 값은 빼고)
function toTone(v: unknown): Tone | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const name = typeof o.name === 'string' ? cleanToneName(o.name) : null;
  if (!isToneId(o.id) || !name || typeof o.rig !== 'object' || o.rig === null) return null;
  const f = (typeof o.files === 'object' && o.files !== null ? o.files : {}) as Record<string, unknown>;
  const files: ToneFiles = {};
  for (const k of ['namA', 'namB', 'ir'] as const) {
    const n = typeof f[k] === 'string' ? cleanName(f[k]) : null;
    if (n) files[k] = n;
  }
  return { id: o.id, name, rig: toneRig(parseRig(JSON.stringify(o.rig))), files };
}

export function parseToneList(v: unknown): Tone[] {
  const out: Tone[] = [];
  for (const x of Array.isArray(v) ? v : []) {
    const t = toTone(x);
    if (t && out.length < MAX_TONES && !out.some((o) => o.id === t.id)) out.push(t);
  }
  return out;
}

export function parseTones(raw: string | null): Tones {
  if (!raw) return NO_TONES;
  try {
    const d = JSON.parse(raw) as { list?: unknown; before?: { from?: unknown } } | null;
    const before = toTone(d?.before);
    return { list: parseToneList(d?.list), before: before && { ...before, from: isToneId(d?.before?.from) ? d.before.from : null } };
  } catch {
    return NO_TONES;
  }
}

// ---------- 톤으로 바꾸기
/** 톤이 기억하는 파일을 지금 보관함에서 찾기. missing = 못 찾은 파일 이름. au: 이 기기에서 외부 이펙트를 쓸 수 있는지 */
export function resolveTone(tone: Tone, lib: Library, au: boolean): { rig: ToneRig; missing: string[] } {
  const missing: string[] = [];
  const find = (id: string | null, kind: Kind, name: string | undefined) => {
    if (!id) return null;
    const it = lib.items.find((i) => i.id === id && i.kind === kind) ?? lib.items.find((i) => i.kind === kind && i.name === name);
    if (!it) missing.push(name ?? '?');
    return it?.id ?? null;
  };
  const r = tone.rig;
  return {
    rig: {
      ...r,
      namA: { ...r.namA, id: find(r.namA.id, 'nam', tone.files.namA) },
      namB: { ...r.namB, id: find(r.namB.id, 'nam', tone.files.namB) },
      irId: find(r.irId, 'ir', tone.files.ir),
      au: au ? r.au : DEFAULT_AU,
    },
    missing,
  };
}

/** 톤을 입힌 Rig 설정 (입력 채널·소리 켜기·녹음 방식은 그대로) */
export const applyTone = (rig: RigSettings, tone: Tone, lib: Library, au: boolean): RigSettings =>
  ({ ...rig, ...resolveTone(tone, lib, au).rig, toneId: tone.id });

/** 소리가 같은지 볼 때 소리와 상관없는 값은 빼기 (빈 칸의 Full/Lite, 고르지 않은 이펙트의 위치 등) */
function essence(r: ToneRig): string {
  const slot = (s: NamSlot) => (s.id ? [s.id, s.lite] : null);
  const any = !!(r.namA.id || r.namB.id);
  return JSON.stringify([
    slot(r.namA), slot(r.namB), any && r.namOn, r.namA.id && r.namB.id ? r.namMix : null,
    r.irId, r.irId ? [r.irOn, r.irMix] : null, r.inputGainDb, r.levelDb, r.au.id ? [r.au.id, r.au.on, r.au.post] : null, r.fx,
  ]);
}
/** 톤을 고른 뒤 아무것도 바꾸지 않았는지 (외부 이펙트 화면 안에서 돌린 노브는 알 수 없음) */
export const sameTone = (rig: RigSettings, tone: Tone, lib: Library, au: boolean) => essence(rig) === essence(resolveTone(tone, lib, au).rig);

/** 바꾸기 전 소리를 기억할 자리. 되돌리기를 누르면 서로 바뀌므로 두 자리를 번갈아 씀 (이펙트 노브 파일이 겹치지 않게) */
export const beforeId = (t: Tones) => (t.before?.id === 'before-1' ? 'before-2' : 'before-1');

// ---------- 목록 고치기
/** 새 톤에 미리 적어 줄 번호 (톤 1, 톤 2 …). 이미 있는 이름은 건너뜀 */
export function nextToneNumber(list: readonly Tone[], nameOf: (n: number) => string): number {
  let n = 1;
  while (list.some((t) => t.name === nameOf(n))) n++;
  return n;
}
/** 같은 id가 있으면 바꾸고, 없으면 맨 뒤에 더함 (너무 많으면 그대로) */
export function putTone(list: Tone[], tone: Tone): Tone[] {
  if (list.some((t) => t.id === tone.id)) return list.map((t) => (t.id === tone.id ? tone : t));
  return list.length < MAX_TONES ? [...list, tone] : list;
}
export function renameTone(list: Tone[], id: string, raw: string): Tone[] {
  const name = cleanToneName(raw);
  return name ? list.map((t) => (t.id === id ? { ...t, name } : t)) : list;
}
/** 백업의 톤 합치기: 이 폰에 있는 톤은 그대로 두고 없는 것만 더함 */
export const mergeTones = (mine: Tone[], more: readonly Tone[]): Tone[] => more.reduce((list, t) => (list.some((x) => x.id === t.id) ? list : putTone(list, t)), mine);
