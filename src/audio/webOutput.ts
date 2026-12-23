// 웹·윈도우: 소리가 나갈 장치 고르기. 앱에서 소리가 나가는 곳은 두 가지뿐이라 여기서 한꺼번에 맞춤.
//  1) 재생기(expo-audio, 안에서 new Audio 를 씀): 재생(play)하는 순간 고른 장치로
//  2) Rig 내 소리 듣기(AudioContext): 열 때 followOutput 으로 등록
// 크롬·엣지(윈도우 앱 포함)만 둘 다 됨. 안 되는 브라우저는 컴퓨터 소리 설정을 따라감.
import { loadSetting, saveSetting } from '../storage';
import { findDevice, isBuiltInSpeaker, OUTPUT_KEY, parseDevice, type AudioDevice } from './inputChoice';

type Sink = { sinkId?: unknown; setSinkId?: (id: string) => Promise<void> };
export const OUTPUT_SUPPORTED = typeof HTMLMediaElement !== 'undefined' && 'setSinkId' in HTMLMediaElement.prototype
  && typeof AudioContext !== 'undefined' && 'setSinkId' in AudioContext.prototype;

let chosen: AudioDevice | null = null;
let sink = ''; // 지금 쓸 장치 번호 ('' = 컴퓨터 설정대로)
const players = new Set<WeakRef<HTMLMediaElement>>();
const contexts = new Set<AudioContext>();
const listeners = new Set<() => void>();

const all = () => navigator.mediaDevices?.enumerateDevices().catch(() => [] as MediaDeviceInfo[]) ?? Promise.resolve([]);

/** 출력 장치 목록 (마이크를 허락하기 전에는 이름을 알 수 없어서 빈 목록) */
export async function listOutputs(): Promise<AudioDevice[]> {
  return (await all()).filter((d) => d.kind === 'audiooutput' && d.label && d.deviceId !== 'default' && d.deviceId !== 'communications')
    .map((d) => ({ id: d.deviceId, name: d.label }));
}

async function route(target: Sink) {
  if (!OUTPUT_SUPPORTED || (target.sinkId ?? '') === sink) return;
  await target.setSinkId?.(sink).catch(() => {}); // 못 바꾸면 원래 장치로 계속 남
}

async function refresh() {
  const devices = await listOutputs();
  // 고른 장치를 뽑았으면 컴퓨터 설정대로. 이름을 아직 모르면 번호를 그대로 써 봄
  sink = (devices.length ? findDevice(devices, chosen)?.id : chosen?.id) ?? '';
  for (const ref of players) {
    const el = ref.deref();
    if (el) route(el); else players.delete(ref);
  }
  await Promise.all([...contexts].map((c) => route(c as Sink)));
}

const ready = OUTPUT_SUPPORTED
  ? loadSetting(OUTPUT_KEY, parseDevice).then((d) => { chosen = d; return refresh(); }).catch(() => {})
  : Promise.resolve();

if (OUTPUT_SUPPORTED) {
  const seen = new WeakSet<HTMLMediaElement>();
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function patchedPlay(this: HTMLMediaElement) {
    if (!seen.has(this)) { seen.add(this); players.add(new WeakRef(this)); }
    route(this);
    return play.call(this);
  };
  navigator.mediaDevices?.addEventListener?.('devicechange', () => { refresh(); });
}

export async function chosenOutput(): Promise<AudioDevice | null> {
  await ready;
  return chosen;
}

/** 직접 고르기 (null = 컴퓨터 설정대로) */
export async function chooseOutput(d: AudioDevice | null) {
  chosen = d;
  saveSetting(OUTPUT_KEY, d).catch(() => {});
  await refresh();
  listeners.forEach((f) => f());
}

export function onOutputChange(f: () => void): () => void {
  listeners.add(f);
  return () => { listeners.delete(f); };
}

/** 이 AudioContext 의 소리를 고른 장치로 보냄 (장치를 바꾸면 따라감, 닫으면 알아서 빠짐) */
export async function followOutput(ctx: AudioContext) {
  await ready;
  contexts.add(ctx);
  ctx.addEventListener('statechange', () => { if (ctx.state === 'closed') contexts.delete(ctx); });
  await route(ctx as Sink);
}

/** 소리가 나가는 장치 이름 (모르면 '') */
export async function outputInfo(): Promise<{ name: string; builtInSpeaker: boolean }> {
  await ready;
  const name = (await all()).find((d) => d.kind === 'audiooutput' && d.deviceId === (sink || 'default'))?.label ?? '';
  return { name, builtInSpeaker: isBuiltInSpeaker(name) };
}
