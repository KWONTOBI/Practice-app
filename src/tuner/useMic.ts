// 마이크 소리를 실시간으로 받기 (휴대폰용). 웹은 useMic.web.ts가 대신 쓰임.
import { useCallback } from 'react';
import { requestRecordingPermissionsAsync, setAudioModeAsync, useAudioStream } from 'expo-audio';

export type MicListener = (samples: Float32Array, sampleRate: number) => void;
export type MicStartResult = 'ok' | 'denied' | 'error';

export function useMic(onSamples: MicListener) {
  const { stream, isStreaming } = useAudioStream({
    sampleRate: 48000,
    channels: 1,
    encoding: 'float32',
    onBuffer: (b) => {
      const all = new Float32Array(b.data);
      if (b.channels <= 1) return onSamples(all, b.sampleRate);
      // 여러 채널이면 첫 채널만 골라냄
      const mono = new Float32Array(Math.floor(all.length / b.channels));
      for (let i = 0; i < mono.length; i++) mono[i] = all[i * b.channels];
      onSamples(mono, b.sampleRate);
    },
  });

  const start = useCallback(async (): Promise<MicStartResult> => {
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return 'denied';
    try {
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true, shouldRouteThroughEarpiece: false });
      await stream.start();
      return 'ok';
    } catch {
      return 'error';
    }
  }, [stream]);

  const stop = useCallback(() => {
    try { stream.stop(); } catch { /* 이미 멈춤 */ }
    setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false }).catch(() => {});
  }, [stream]);

  return { listening: isStreaming, start, stop };
}
