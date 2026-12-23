// 녹음 듣기 음량: 목표 카드·처음 vs 지금 비교·공유 글이 한 값을 같이 쓰고 기억함 (플레이어·메트로놈 노브와는 따로)
import { useEffect, useSyncExternalStore } from 'react';
import type { AudioPlayer } from 'expo-audio';
import { loadSetting, saveSetting } from '../storage';
import { cleanVolume, LISTEN_VOLUME_KEY, parseVolume, volumeGain } from './volume';

let volume = 1;
let asked = false; // 저장된 값을 불러왔거나, 그 전에 노브를 돌렸음
const listeners = new Set<() => void>();
const put = (v: number) => {
  volume = v;
  listeners.forEach((l) => l());
};

const subscribe = (l: () => void) => {
  listeners.add(l);
  if (!asked) {
    asked = true;
    const before = volume;
    loadSetting(LISTEN_VOLUME_KEY, parseVolume).then((v) => { if (volume === before) put(v); });
  }
  return () => { listeners.delete(l); };
};

export const setListenVolume = (v: number) => {
  put(cleanVolume(v));
  saveSetting(LISTEN_VOLUME_KEY, volume).catch(() => {});
};

/** 지금 음량을 재생기에 맞춤. 웹은 replace()하면 음량이 처음으로 돌아가서, 녹음을 바꿔 끼운 뒤에도 꼭 부를 것 */
export const applyListenVolume = (player: AudioPlayer) => {
  player.volume = volumeGain(volume);
};

export const useListenVolume = () => useSyncExternalStore(subscribe, () => volume, () => 1);

/** 노브를 돌리면 이 재생기의 소리도 바로 바뀜 */
export function useListenGain(player: AudioPlayer) {
  const v = useListenVolume();
  useEffect(() => { applyListenVolume(player); }, [player, v]);
}
