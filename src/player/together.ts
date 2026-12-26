// 🎧 '같이 시작': 녹음이 시작되는 순간 플레이어에 올려 둔 노래도 틀고, 녹음이 끝나면 멈춰서 시작한 자리로 되돌림
// 노래가 조금 늦게 나와도 괜찮음: 섞을 때는 노래가 실제로 나온 자리(watchBacking)를 보고 맞춤
import { useSyncExternalStore } from 'react';
import { recordFrom } from './backing';
import { backingSettings, backingSong, onBacking, type BackingSong } from './backingStore';
import { MIX_SUPPORTED } from './mix';

export type Together = {
  /** 노래 멈추기 (녹음을 멈춘 바로 다음에) */
  stop: () => void;
  /** 시작한 자리로 되돌리기 → 다시 녹음해도 같은 자리부터 */
  rewind: () => void;
};

const NEAR = 0.02;
const go = ({ player }: BackingSong, sec: number) => {
  // 0, 0: 아이폰이 '비슷한 자리'가 아니라 딱 그 자리로 가게
  if (Math.abs(player.currentTime - sec) > NEAR) player.seekTo(sec, 0, 0).catch(() => {});
};
const startAt = (s: BackingSong) => recordFrom(s.player.currentTime, s.player.duration, s.loopA);

/** 녹음을 시작하면 노래도 저절로 나오는 설정인지 */
const joins = () => !!backingSong() && MIX_SUPPORTED && backingSettings().auto;
export const useSongJoins = () => useSyncExternalStore(onBacking, joins, () => false);

/** 지금 녹음하면 노래가 나오는지 (저절로 나오거나, 이미 나오는 중) → 그러면 마디도 안 세고 메트로놈도 안 울림 */
export function songPlays(): boolean {
  try {
    return joins() || !!backingSong()?.player.playing;
  } catch {
    return false; // 재생기가 정리되는 중
  }
}

/** 같이 시작할 노래. 꺼 뒀거나, 노래가 없거나, 이미 나오고 있으면(그대로 둠) null */
const waiting = () => {
  const s = backingSong();
  return s && joins() && !s.player.playing ? s : null;
};

/** 녹음을 준비하기 전에: 시작할 자리로 미리 옮겨 둬서 바로 나올 수 있게 */
export function cueSong() {
  try {
    const s = waiting();
    if (s) go(s, startAt(s));
  } catch {
    // 노래를 못 틀어도 녹음은 그대로
  }
}

/** 녹음을 시작한 바로 다음에: 노래 틀기. 우리가 튼 게 아니면 null */
export function startSong(): Together | null {
  try {
    const s = waiting();
    if (!s) return null;
    const from = startAt(s);
    go(s, from);
    s.player.play();
    // 녹음하는 사이에 다른 노래로 바꿨으면 건드리지 않음
    const ours = (then: (now: BackingSong) => void) => {
      try {
        const now = backingSong();
        if (now?.uri === s.uri) then(now);
      } catch {
        // 재생기가 정리되는 중
      }
    };
    return {
      stop: () => ours((now) => now.player.pause()),
      rewind: () => ours((now) => { if (!now.player.playing) go(now, from); }),
    };
  } catch {
    return null;
  }
}
