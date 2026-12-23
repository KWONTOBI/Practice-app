// 웹·윈도우: 마이크 열기를 한곳에서. 튜너·Rig·녹음이 모두 같은 입력 장치를 쓰게 함.
// (예전엔 튜너만 장치를 골랐고 Rig·녹음은 컴퓨터 기본 마이크로 열려서, 인터페이스를 꽂아도 맥북 마이크로 녹음됐음)
import { loadSetting, saveSetting } from '../storage';
import { INPUT_KEY, parseDevice, pickInput, type AudioDevice } from './inputChoice';

let chosen: AudioDevice | null | undefined; // undefined = 아직 안 읽음
const listeners = new Set<() => void>();

export async function chosenInput(): Promise<AudioDevice | null> {
  if (chosen === undefined) {
    const saved = await loadSetting(INPUT_KEY, parseDevice);
    if (chosen === undefined) chosen = saved; // 읽는 사이에 새로 골랐으면 그쪽
  }
  return chosen;
}

/** 직접 고르기 (null = 자동) */
export function chooseInput(d: AudioDevice | null) {
  chosen = d;
  saveSetting(INPUT_KEY, d).catch(() => {});
  listeners.forEach((f) => f());
}

/** 고른 장치가 바뀌거나 장치를 꽂고 뺄 때 알려 줌 */
export function onInputsChange(f: () => void): () => void {
  listeners.add(f);
  navigator.mediaDevices?.addEventListener?.('devicechange', f);
  return () => {
    listeners.delete(f);
    navigator.mediaDevices?.removeEventListener?.('devicechange', f);
  };
}

const VIRTUAL_IDS = ['default', 'communications']; // 크롬이 만든 '기본값' 줄 (진짜 장치와 겹침)

/** 입력 장치 목록. 마이크 허락을 받기 전에는 이름을 알 수 없어서 빈 목록 */
export async function listInputs(): Promise<AudioDevice[]> {
  const all = await navigator.mediaDevices.enumerateDevices().catch(() => []);
  return all.filter((d) => d.kind === 'audioinput' && d.label && !VIRTUAL_IDS.includes(d.deviceId)).map((d) => ({ id: d.deviceId, name: d.label }));
}

export type OpenMic = { stream: MediaStream; device: AudioDevice; devices: AudioDevice[] };

/** 마이크 열기: 고른 장치 → 오디오 인터페이스 → 컴퓨터 기본 마이크 순서 */
export async function openMic(): Promise<OpenMic> {
  // 악기 소리 그대로 받기 (말소리용 잡음 제거·자동 음량·울림 제거는 끔). 인터페이스면 2채널
  const get = (id?: string) => navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 },
      ...(id ? { deviceId: { exact: id } } : {}),
    },
  });
  // 방금 뺀 장치 등으로 못 열면 기본 마이크로 (허락을 안 한 것이면 그대로 실패)
  const open = async (id?: string) => {
    try {
      return await get(id);
    } catch (e) {
      if (!id || (e instanceof DOMException && e.name === 'NotAllowedError')) throw e;
      return get();
    }
  };
  const want = await chosenInput();
  let devices = await listInputs();
  let pick = pickInput(devices, want);
  let stream = await open(pick?.id);
  if (!devices.length) {
    // 처음 허락한 순간: 이제야 이름이 보임 → 맞는 장치로 다시 엶
    devices = await listInputs();
    pick = pickInput(devices, want);
    if (pick && stream.getAudioTracks()[0]?.getSettings().deviceId !== pick.id) {
      stream.getTracks().forEach((tr) => tr.stop());
      stream = await open(pick.id);
    }
  }
  const track = stream.getAudioTracks()[0];
  const id = track?.getSettings().deviceId ?? '';
  const label = track?.label ?? '';
  // 크롬은 기본 마이크를 '기본값 - 맥북 마이크'로 알려 줌 → 목록의 진짜 장치로
  const device = devices.find((d) => d.id === id) ?? devices.find((d) => label.endsWith(d.name)) ?? { id, name: label };
  return { stream, device, devices };
}
