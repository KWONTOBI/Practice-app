// 🎵 앱 안의 모든 재생기는 expo-audio의 useAudioPlayer 대신 이것으로 만듦.
// 안드로이드에서 'USB 직접 연결'을 켜면 폰의 원래 소리 길이 인터페이스를 못 쓰므로, 재생기를 Rig 엔진에 알려 두어야 노래·메트로놈도 인터페이스로 나옴.
// 다른 기기에서는 expo-audio의 것과 똑같음
import { useEffect } from 'react';
import { type AudioPlayer, useAudioPlayer as useExpoPlayer } from 'expo-audio';
import { attachPlayer } from '../tone/live';

export function useAudioPlayer(...args: Parameters<typeof useExpoPlayer>): AudioPlayer {
  const player = useExpoPlayer(...args);
  useEffect(() => attachPlayer(player), [player]);
  return player;
}
