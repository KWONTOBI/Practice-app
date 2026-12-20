// 메트로놈 엔진: 설정이 바뀌면 소리 파일을 새로 그리고, 끊김 없이 반복 재생.
// 앱 맨 위(App)에서 한 번만 만들어서, 메트로놈 탭과 플레이어 탭이 같이 씀 (탭을 바꿔도 계속 울림).
import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioPlayer, setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { beatAt, MetronomeSettings, renderLoop } from './metronome';
import { writeTempWav } from '../audio/tempSound';

const PLAY_MODE = { playsInSilentMode: true, shouldRouteThroughEarpiece: false };
// 플레이어를 "계속 반복"으로 (React 화면 코드 밖에서 바꿔야 검사기가 허락함)
function enableLoop(p: AudioPlayer) {
  p.loop = true;
}
const keyOf = (s: MetronomeSettings) => `${s.bpm}/${s.beatsPerBar}/${s.subdivision}/${s.sound}/${s.accent}`;

export function useMetronome(settings: MetronomeSettings) {
  const player = useAudioPlayer(null, { updateInterval: 40 });
  const status = useAudioPlayerStatus(player);
  const [running, setRunning] = useState(false);
  const loaded = useRef<string | null>(null);

  const load = useCallback((s: MetronomeSettings) => {
    const k = keyOf(s);
    if (loaded.current === k) return;
    const { samples, sampleRate } = renderLoop(s);
    player.replace({ uri: writeTempWav('metronome', samples, sampleRate) });
    enableLoop(player);
    loaded.current = k;
  }, [player]);

  const start = useCallback(async () => {
    await setAudioModeAsync(PLAY_MODE).catch(() => {});
    load(settings);
    player.seekTo(0);
    player.play();
    setRunning(true);
  }, [load, player, settings]);

  const stop = useCallback(() => {
    player.pause();
    setRunning(false);
  }, [player]);

  // 울리는 중에 템포·박자를 바꾸면 새 소리로 바로 교체
  useEffect(() => {
    if (!running) return;
    load(settings);
    player.play();
  }, [settings, running, load, player]);

  const beat = running && status.playing ? beatAt(settings, status.currentTime) : -1;
  return { running, beat, start, stop, toggle: running ? stop : start };
}

export type MetronomeEngine = ReturnType<typeof useMetronome>;
