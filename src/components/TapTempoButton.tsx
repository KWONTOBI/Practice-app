// 👆 탭 템포 버튼: 손가락이 "닿는 순간"(onPressIn)의 시각으로 계산.
// 예전엔 손을 "뗄 때"(onPress) 앱 쪽 시계(Date.now)로 재서, 떼는 타이밍·화면 그리기 지연만큼 들쭉날쭉했음.
// 폰이 알려 주는 터치 시각(nativeEvent.timestamp)을 쓰면 앱이 바빠도 정확함.
import { useRef, useState } from 'react';
import { GestureResponderEvent, StyleProp, ViewStyle } from 'react-native';
import { CButton } from './crayon';
import { colors } from '../theme';
import { tapTempo } from '../metronome/metronome';

export function useTapTempo(onBpm: (bpm: number) => void) {
  const taps = useRef<number[]>([]);
  const [count, setCount] = useState(0);
  const onTap = (e: GestureResponderEvent) => {
    const ts = e?.nativeEvent?.timestamp;
    const now = typeof ts === 'number' && ts > 0 ? ts : performance.now();
    const r = tapTempo(taps.current, now);
    taps.current = r.taps;
    setCount(r.taps.length);
    if (r.bpm) onBpm(r.bpm);
  };
  return { onTap, count };
}

export function TapTempoButton({ label, onBpm, accessibilityLabel, style, color = colors.sky }: {
  label: string; onBpm: (bpm: number) => void; accessibilityLabel?: string; style?: StyleProp<ViewStyle>; color?: string;
}) {
  const { onTap, count } = useTapTempo(onBpm);
  return <CButton label={count > 1 ? `${label} ×${count}` : label} color={color} onPressIn={onTap} style={style} accessibilityLabel={accessibilityLabel} />;
}
