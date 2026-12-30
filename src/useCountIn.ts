// 녹음 메트로놈: 설정한 박자로 카운트인(1·2마디)을 울린 뒤 onDone(녹음 시작)을 부르고,
// '녹음 중에도 울리기'가 켜져 있으면 녹음하는 동안 계속 울림 (stop을 부를 때까지).
// 박마다 소리를 따로 틀면 아이폰에서 소리가 빠질 때가 있어서, 소리 파일 하나로 미리 그려 두고 한 번만 재생함.
// 녹음 중 메트로놈은 '카운트인 + 이어지는 마디'가 한 파일(끊김 없이 반복)이라 카운트인과 박자가 그대로 이어짐.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioPlayer } from 'expo-audio';
import { CountInSettings, countInSchedule, renderClickLoop, renderCountIn } from './countIn';
import { writeTempWav } from './audio/tempSound';
import { useAudioPlayer } from './audio/player';
import { KEEP_ALIVE } from './audio/session';

const RATE = 22050; // 똑딱 소리엔 이 정도면 충분 (파일이 작아서 빨리 만들어짐)

// 재생기 설정 바꾸기 (React 화면 코드 밖에서 바꿔야 검사기가 허락함)
function setLoop(p: AudioPlayer, loop: boolean) {
  p.loop = loop;
}
function setVolume(p: AudioPlayer, v: number) {
  p.volume = v;
}

export function useCountIn(settings: CountInSettings) {
  const player = useAudioPlayer(null, KEEP_ALIVE);
  const loaded = useRef<string | null>(null);
  const busy = useRef(false); // 울리는 중엔 소리 파일을 바꾸지 않음 (녹음 중 박자가 끊기지 않게)
  const run = useRef(0); // 취소하면 숫자가 바뀌어서, 늦게 도착한 예약은 무시됨
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const [beat, setBeat] = useState(0); // 지금 몇 번째 박인지 (0 = 아직)
  const [counting, setCounting] = useState(false);
  const [clicking, setClicking] = useState(false); // 녹음 중 메트로놈이 울리는 중

  const load = useCallback((s: CountInSettings) => {
    const key = `${s.click ? 'loop' : 'once'}/${s.bpm}/${s.bars}/${s.beatsPerBar}/${s.subdivision}/${s.sound}`;
    if (loaded.current === key) return;
    const { samples, sampleRate } = s.click ? renderClickLoop(s, RATE) : renderCountIn(s, RATE);
    player.replace({ uri: writeTempWav('count-in', samples, sampleRate) });
    setLoop(player, s.click);
    loaded.current = key;
  }, [player]);

  // 설정이 바뀌면 미리 그려 둠 → 녹음 버튼을 누르면 바로 울림
  useEffect(() => { if (!busy.current) load(settings); }, [settings, load]);
  // 소리 크기는 울리는 중에도 바로 바뀜
  useEffect(() => { setVolume(player, settings.volume); }, [settings.volume, player]);

  /** 카운트인·녹음 중 메트로놈 모두 멈춤 */
  const stop = useCallback(() => {
    run.current++;
    timers.current.forEach(clearTimeout);
    timers.current = [];
    player.pause();
    busy.current = false;
    setBeat(0);
    setCounting(false);
    setClicking(false);
  }, [player]);
  useEffect(() => () => {
    run.current++;
    timers.current.forEach(clearTimeout);
  }, []); // 화면이 사라지면 예약 모두 취소

  /** onDone이 있으면 녹음용 (카운트인 뒤 녹음 시작, '녹음 중에도 울리기'면 계속 울림), 없으면 미리 듣기 */
  const start = useCallback((s: CountInSettings, onDone?: () => void) => {
    stop();
    const me = run.current;
    busy.current = true;
    setCounting(true);
    load(s);
    setVolume(player, s.volume);
    const { beats, recordAt } = countInSchedule(s);
    const keep = !!onDone && s.click;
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
        setBeat(0);
        setCounting(false);
        if (keep) setClicking(true);
        else {
          player.pause();
          busy.current = false;
        }
        onDone?.();
      });
    });
  }, [player, stop, load]);

  return { beat, counting, clicking, start, cancel: stop, stop };
}
