// 음량 노브: 위·오른쪽으로 끌면 커지고, 아래·왼쪽으로 끌면 작아짐. −·+ 버튼은 5%씩.
// small: 버튼 옆에 한 줄로 놓는 작은 노브 (이름은 안 보이고 화면 읽기에만)
// show: 음량이 아닌 노브 (Rig 이펙터). 작은 노브 위에 이름, 아래에 show가 만든 글자를 보여 줌
import { useEffect, useRef } from 'react';
import { GestureResponderEvent, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { CButton, CText } from './crayon';
import { useScrollLock } from './ScrollLock';
import { snapKnob, VOLUME_STEP } from '../audio/volume';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const SIZE = 92;
const SMALL = 56;
const DRAG = 160; // 이만큼(px) 끌면 0 → 100%
const TICKS = 11;
const angle = (v: number) => -135 + v * 270; // 왼쪽 아래(0) → 오른쪽 아래(100%)
// 웹: 노브를 끄는 동안 화면이 밀리거나 글자가 선택되지 않게
const WEB_STYLE = (Platform.OS === 'web' ? { touchAction: 'none', userSelect: 'none', cursor: 'grab' } : {}) as ViewStyle;

export function Knob({ label, value, onChange, color = colors.yellow, small: slim, show, step: grid = VOLUME_STEP }: {
  label: string; value: number; onChange: (v: number) => void; color?: string; small?: boolean;
  show?: (v: number) => string; step?: number;
}) {
  const { t } = useI18n();
  const drag = useRef<{ x: number; y: number; from: number; last: number } | null>(null);
  const lockScroll = useScrollLock();
  useEffect(() => () => lockScroll(false), [lockScroll]); // 끄는 중에 노브가 사라져도 스크롤이 잠긴 채 남지 않게
  const small = slim || !!show;
  const pct = Math.round(value * 100);
  const text = show ? show(value) : `${pct}%`;
  const step = (dir: 1 | -1) => onChange(snapKnob(value + dir * grid, grid));

  const grant = (e: GestureResponderEvent) => {
    drag.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, from: value, last: value };
    lockScroll(true);
    return true; // 끄는 동안 화면이 위아래로 밀리지 않게 (안드로이드는 이것만으로 막힘)
  };
  const move = (e: GestureResponderEvent) => {
    const d = drag.current;
    if (!d) return;
    const next = snapKnob(d.from + (e.nativeEvent.pageX - d.x + d.y - e.nativeEvent.pageY) / DRAG, grid);
    if (next === d.last) return;
    d.last = next;
    onChange(next);
  };
  const end = () => { drag.current = null; lockScroll(false); };

  const minus = <CButton small label="−" color={colors.card} disabled={value <= 0} onPress={() => step(-1)} accessibilityLabel={`${label}: ${show ? t('줄이기') : t('음량 줄이기')}`} />;
  const plus = <CButton small label="+" color={colors.card} disabled={value >= 1} onPress={() => step(1)} accessibilityLabel={`${label}: ${show ? t('늘리기') : t('음량 키우기')}`} />;
  const dial = (
    <View style={[s.dial, small && s.dialSmall, WEB_STYLE]} accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: pct, text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(e) => step(e.nativeEvent.actionName === 'increment' ? 1 : -1)}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
      onResponderGrant={grant} onResponderMove={move} onResponderRelease={end} onResponderTerminate={end}>
      {Array.from({ length: TICKS }, (_, i) => {
        const on = value > 0 && i / (TICKS - 1) <= value + 0.001;
        return (
          <View key={i} pointerEvents="none" style={[s.spin, small && s.dialSmall, { transform: [{ rotate: `${angle(i / (TICKS - 1))}deg` }] }]}>
            <View style={[s.tick, small && s.tickSmall, on && { backgroundColor: colors.ink }]} />
          </View>
        );
      })}
      <View pointerEvents="none" style={[s.knob, small && s.knobSmall, { backgroundColor: value > 0 || show ? color : colors.card, transform: [{ rotate: `${angle(value)}deg` }] }]}>
        <View style={[s.pointer, small && s.pointerSmall]} />
      </View>
    </View>
  );
  if (small) {
    return (
      <View style={show && s.wrap}>
        {show && <CText style={s.labelSmall}>{label}</CText>}
        <View style={s.row}>
          {minus}
          <View style={s.wrapSmall}>
            {dial}
            <CText bold style={s.pctSmall}>{show ? text : value > 0 ? `🔊 ${text}` : '🔇'}</CText>
          </View>
          {plus}
        </View>
      </View>
    );
  }
  return (
    <View style={s.wrap}>
      <CText bold style={s.label}>{label}</CText>
      {dial}
      <View style={s.row}>
        {minus}
        <CText bold style={s.pct}>{value > 0 ? text : '🔇'}</CText>
        {plus}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { alignItems: 'center', gap: 2 },
  label: { fontSize: 16, textAlign: 'center' },
  labelSmall: { fontSize: 15, textAlign: 'center' },
  dial: { width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  spin: { position: 'absolute', width: SIZE, height: SIZE, alignItems: 'center' },
  tick: { width: 4, height: 8, borderRadius: 2, backgroundColor: colors.hint },
  knob: { width: 64, height: 64, borderRadius: 32, borderWidth: 2.5, borderColor: colors.ink, alignItems: 'center' },
  pointer: { width: 5, height: 20, borderRadius: 3, marginTop: 4, backgroundColor: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  wrapSmall: { alignItems: 'center' },
  dialSmall: { width: SMALL, height: SMALL },
  tickSmall: { width: 3, height: 5 },
  knobSmall: { width: 40, height: 40, borderRadius: 20 },
  pointerSmall: { width: 4, height: 13, marginTop: 3 },
  pctSmall: { fontSize: 14, minWidth: 56, textAlign: 'center' },
  pct: { fontSize: 17, minWidth: 46, textAlign: 'center' },
});
