// 화면 구석에서 동물이 빼꼼 나왔다가 들어가는 장식. 터치는 통과시켜 버튼을 가리지 않음.
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { msg } from '../i18n/fill';

const ANIMALS = ['🦕', '🦖', '🐰', '🐻', '🐥', '🐱', '🐶', '🐼', '🦒', '🐢', '🦔', '🐸'];
const CHEERS = [msg('화이팅!'), msg('연습 최고!'), msg('오늘도 한 걸음!'), msg('멋져요!'), msg('한 번 더?'), msg('좋은 소리~'), null];
type Edge = 'bottom' | 'left' | 'right';
type Peek = { emoji: string; edge: Edge; pos: number; cheer: (typeof CHEERS)[number] };

const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
const useNative = Platform.OS !== 'web';
const SIZE = 64;

export function PeekingAnimals({ enabled }: { enabled: boolean }) {
  const { t } = useI18n();
  const [peek, setPeek] = useState<Peek | null>(null);
  const [v] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const next = () => {
      timer = setTimeout(() => {
        if (!alive) return;
        setPeek({ emoji: pick(ANIMALS), edge: pick(['bottom', 'bottom', 'left', 'right'] as const), pos: 15 + Math.random() * 60, cheer: pick(CHEERS) });
        v.setValue(0);
        Animated.sequence([
          Animated.timing(v, { toValue: 1, duration: 550, easing: Easing.out(Easing.back(2)), useNativeDriver: useNative }),
          Animated.delay(1800),
          Animated.timing(v, { toValue: 0, duration: 450, easing: Easing.in(Easing.quad), useNativeDriver: useNative }),
        ]).start(() => alive && next());
      }, 5000 + Math.random() * 7000); // 5~12초마다 한 마리
    };
    next();
    return () => { alive = false; clearTimeout(timer); v.stopAnimation(); };
  }, [enabled, v]);

  if (!enabled || !peek) return null;
  const hide = SIZE * 0.95;
  const show = SIZE * 0.55;
  const move = v.interpolate({ inputRange: [0, 1], outputRange: [0, -show] });
  const moveX = v.interpolate({ inputRange: [0, 1], outputRange: [0, show] });
  const wiggle = v.interpolate({ inputRange: [0, 0.7, 1], outputRange: ['0deg', '-10deg', '6deg'] });

  const place =
    peek.edge === 'bottom' ? { bottom: -hide, left: `${peek.pos}%` as const, transform: [{ translateY: move }, { rotate: wiggle }] }
    : peek.edge === 'left' ? { left: -hide, top: `${peek.pos}%` as const, transform: [{ translateX: moveX }, { rotate: '25deg' }, { rotate: wiggle }] }
    : { right: -hide, top: `${peek.pos}%` as const, transform: [{ translateX: Animated.multiply(moveX, -1) }, { rotate: '-25deg' }, { rotate: wiggle }] };

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
      <Animated.View style={[s.animal, place]}>
        {!!peek.cheer && peek.edge === 'bottom' && (
          <Animated.View style={[s.bubble, { opacity: v }]}>
            <CText bold style={{ fontSize: 15 }}>{t(peek.cheer)}</CText>
          </Animated.View>
        )}
        <CText style={s.emoji}>{peek.emoji}</CText>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  animal: { position: 'absolute', width: SIZE, height: SIZE, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 52, lineHeight: 62, fontFamily: undefined },
  bubble: { position: 'absolute', bottom: SIZE - 4, minWidth: 90, backgroundColor: '#fff', borderWidth: 2, borderColor: colors.ink,
    borderRadius: 14, paddingHorizontal: 8, paddingVertical: 2, alignItems: 'center' },
});
