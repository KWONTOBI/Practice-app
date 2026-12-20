// 메트로놈 카운트인: 설정한 BPM으로 4박/8박 똑딱 소리를 낸 뒤 onDone(녹음 시작)을 부름.
// 박마다 소리를 따로 틀면 아이폰에서 소리가 빠질 때가 있어서, 카운트인 전체를 소리 파일 하나로 미리 그려 두고 한 번만 재생함.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useAudioPlayer } from 'expo-audio';
import { CountInSettings, countInSchedule, renderCountIn } from './countIn';
import { writeTempWav } from './audio/tempSound';

const RATE = 22050; // 똑딱 소리엔 이 정도면 충분 (파일이 작아서 빨리 만들어짐)

export function useCountIn(settings: CountInSettings) {
  const player = useAudioPlayer(null);
  const loaded = useRef<string | null>(null);
  const run = useRef(0); // 취소하면 숫자가 바뀌어서, 늦게 도착한 예약은 무시됨
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [beat, setBeat] = useState(0); // 지금 몇 번째 박인지 (0 = 아직)
  const [counting, setCounting] = useState(false);

  const load = useCallback((s: CountInSettings) => {
    const key = `${s.bpm}/${s.beats}`;
    if (loaded.current === key) return;
    const { samples, sampleRate } = renderCountIn(s, RATE);
    player.replace({ uri: writeTempWav('count-in', samples, sampleRate) });
    loaded.current = key;
  }, [player]);

  // 설정이 바뀌면 미리 그려 둠 → 녹음 버튼을 누르면 바로 울림
  useEffect(() => { load(settings); }, [settings, load]);

  const cancel = useCallback(() => {
    run.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    player.pause();
    setBeat(0);
    setCounting(false);
  }, [player]);
  useEffect(() => () => {
    run.current++;
    timers.current.forEach(clearTimeout);
  }, []); // 화면이 사라지면 예약 모두 취소

  const start = useCallback((s: CountInSettings, onDone?: () => void) => {
    cancel();
    const me = run.current;
    setCounting(true);
    load(s);
    const { beats, recordAt } = countInSchedule(s);
    player.seekTo(0).catch(() => {}).then(() => {
      if (run.current !== me) return;
      player.play();
      // 화면 숫자와 녹음 시작 시각은 "재생 시작 + n박"으로 계산 (소리는 파일이 정확히 맞춰 줌)
      const t0 = Date.now();
      const at = (ms: number, fn: () => void) => timers.current.push(setTimeout(fn, Math.max(0, t0 + ms - Date.now())));
      beats.forEach((ms, i) => at(ms, () => setBeat(i + 1)));
      at(recordAt, () => {
        if (run.current !== me) return;
        timers.current = [];
        player.pause();
        setBeat(0);
        setCounting(false);
        onDone?.();
      });
    });
  }, [player, cancel, load]);

  return { beat, counting, start, cancel };
}
