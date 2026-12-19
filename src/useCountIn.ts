// 메트로놈 카운트인: 설정한 BPM으로 4박/8박 똑딱 소리를 낸 뒤 onDone(녹음 시작)을 부름.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAudioPlayer } from 'expo-audio';
import { CountInSettings, countInSchedule, isAccent } from './countIn';

export function useCountIn() {
  const accent = useAudioPlayer(require('../assets/sounds/click-accent.wav'));
  const normal = useAudioPlayer(require('../assets/sounds/click.wav'));
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [beat, setBeat] = useState(0); // 지금 몇 번째 박인지 (0 = 아직)
  const [counting, setCounting] = useState(false);

  const cancel = useCallback(() => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
    setBeat(0);
    setCounting(false);
  }, []);
  useEffect(() => cancel, [cancel]); // 화면이 사라지면 예약된 소리 모두 취소

  const start = useCallback((settings: CountInSettings, onDone?: () => void) => {
    cancel();
    setCounting(true);
    const { beats, recordAt } = countInSchedule(settings);
    // 예약 시각을 "시작 시각 + n박"으로 계산해서, 타이머가 조금씩 늦어져도 박자가 밀리지 않게 함
    const t0 = Date.now() + 150;
    const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, Math.max(0, t0 + ms - Date.now())));
    beats.forEach((ms, i) => at(ms, () => {
      const p = isAccent(i) ? accent : normal;
      p.seekTo(0);
      p.play();
      setBeat(i + 1);
    }));
    at(recordAt, () => {
      timers.current = [];
      setBeat(0);
      setCounting(false);
      onDone?.();
    });
  }, [accent, normal, cancel]);

  return { beat, counting, start, cancel };
}
