// 🐣 내 비둘기: 목표 화면 위쪽. 톡 누르면 폴짝 뛰며 한마디씩 함 (src/pet.ts)
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { daysToGrow, petStage, type Pet } from '../pet';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { msg } from '../i18n/fill';

const useNative = Platform.OS !== 'web';
const ART = [
  require('../../assets/pet-0.png'), require('../../assets/pet-1.png'), require('../../assets/pet-2.png'),
  require('../../assets/pet-3.png'), require('../../assets/pet-4.png'), require('../../assets/pet-5.png'),
];
const SAYS = [msg('쓰담쓰담, 기분 좋아요!'), msg('오늘도 같이 연습해요!'), msg('조금만 해도 충분해요!'), msg('당신 연주를 듣는 게 제일 좋아요!')];

export function PetRow({ pet, days, today, reduceMotion, onSeen }: { pet: Pet; days: number; today: string; reduceMotion: boolean; onSeen: (stage: number) => void }) {
  const { t } = useI18n();
  const [taps, setTaps] = useState(0);
  const [hop] = useState(() => new Animated.Value(0));
  const stage = petStage(pet, days);
  const left = daysToGrow(stage, days);
  const missed = pet.welcome === today;
  const grew = stage > pet.seen;
  const glad = missed || grew;

  const jump = (times: number) => {
    if (reduceMotion) return;
    hop.setValue(0);
    const step = (toValue: number) => Animated.timing(hop, { toValue, duration: 140, easing: toValue ? Easing.out(Easing.quad) : Easing.in(Easing.quad), useNativeDriver: useNative });
    Animated.sequence(Array.from({ length: times }, () => [step(1), step(0)]).flat()).start();
  };
  // 자랐거나 오랜만이면 스스로 폴짝폴짝
  useEffect(() => {
    if (!glad || reduceMotion) return;
    const a = Animated.loop(Animated.sequence([
      Animated.timing(hop, { toValue: 1, duration: 180, easing: Easing.out(Easing.quad), useNativeDriver: useNative }),
      Animated.timing(hop, { toValue: 0, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: useNative }),
      Animated.delay(500),
    ]), { iterations: 6 });
    a.start();
    return () => { a.stop(); hop.setValue(0); };
  }, [glad, reduceMotion, hop]);

  const growth = left === null ? t('다 자랐어요! 연습한 날 {n}일', { n: days }) : t('{n}일 더 연습하면 자라요', { n: left });
  const say = missed ? t('보고 싶었어요! 다시 와 줘서 고마워요 💛')
    : grew ? t('저 이만큼 자랐어요! 고마워요 🎉')
    : taps === 0 ? growth
    : stage < 2 ? (taps % 2 ? t('콩콩! 알 속에서 소리가 나요') : growth)
    : taps % 3 === 0 ? growth : t(SAYS[(taps - Math.floor(taps / 3) - 1) % SAYS.length]);

  return (
    <Pressable style={s.row} accessibilityRole="button" accessibilityLabel={`${t('내 비둘기')}: ${say}`}
      onPress={() => { if (glad) onSeen(stage); else setTaps((n) => n + 1); jump(glad ? 1 : 2); }}>
      <Animated.View style={{ transform: [
        { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) },
        { rotate: hop.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-6deg'] }) },
      ] }}>
        <Image source={ART[stage]} style={s.pet} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
      <View style={[s.bubble, glad && s.glad]}>
        <View style={[s.tail, glad && s.glad]} />
        <CText bold style={s.say}>{say}</CText>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12, alignSelf: 'flex-start', maxWidth: '100%' },
  pet: { width: 68, height: 68 },
  bubble: { flexShrink: 1, backgroundColor: colors.card, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  glad: { backgroundColor: '#FFE9A0' },
  tail: { position: 'absolute', left: -7, top: '50%', width: 12, height: 12, marginTop: -4, backgroundColor: colors.card, borderLeftWidth: 2.5, borderBottomWidth: 2.5,
    borderColor: colors.ink, transform: [{ rotate: '45deg' }] },
  say: { fontSize: 17, lineHeight: 21 },
});
