import { useEffect } from 'react';
import type { AudioPlayer, AudioStatus } from 'expo-audio';

/** 고른 재생 속도를 지킴 (rate: 1 = 100%).
 *  아이폰은 화면 잠금·다른 앱·전화 뒤에 소리를 이어 틀 때 속도를 100%로 되돌림 → 고른 속도와 다르면 다시 맞춤 */
export function useKeepRate(player: AudioPlayer, status: AudioStatus, rate: number) {
  const real = status.playing ? status.playbackRate : null;
  useEffect(() => {
    if (real !== null && Math.abs(real - rate) > 0.005) player.setPlaybackRate(rate, 'high'); // 'high': 음 높이는 그대로
  }, [player, rate, real]);
}
