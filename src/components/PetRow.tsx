// 🐣 내 비둘기(또는 고른 친구): 목표 화면 위쪽. 톡 누르면 폴짝 뛰며 한마디씩 함 (src/pet.ts)
// 🥚 새 알이 있으면 옆에 같이 보임. 깨어날 때가 되면 들썩이고, 누르면 알 깨우는 창이 열림 (src/hatch.ts)
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { EGG_ART, PAL_ART, PET_ART, useEggLine } from './Friends';
import { daysToGrow, petStage, type Pet } from '../pet';
import { animalOf, type Egg } from '../hatch';
import { stampName } from '../stamps';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { msg } from '../i18n/fill';

const useNative = Platform.OS !== 'web';
const SAYS = [msg('쓰담쓰담, 기분 좋아요!'), msg('오늘도 같이 연습해요!'), msg('조금만 해도 충분해요!'), msg('당신 연주를 듣는 게 제일 좋아요!')];

/** 폴짝폴짝. glad면 스스로 몇 번 뜀 */
function useHop(glad: boolean, reduceMotion: boolean) {
  const [hop] = useState(() => new Animated.Value(0));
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
  const jump = (times: number) => {
    if (reduceMotion) return;
    hop.setValue(0);
    const step = (toValue: number) => Animated.timing(hop, { toValue, duration: 140, easing: toValue ? Easing.out(Easing.quad) : Easing.in(Easing.quad), useNativeDriver: useNative });
    Animated.sequence(Array.from({ length: times }, () => [step(1), step(0)]).flat()).start();
  };
  const style = { transform: [
    { translateY: hop.interpolate({ inputRange: [0, 1], outputRange: [0, -10] }) },
    { rotate: hop.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '-6deg'] }) },
  ] };
  return { jump, style };
}

export function PetRow({ pet, days, today, egg, reduceMotion, onSeen, onHatch }: {
  pet: Pet; days: number; today: string; egg: Egg; reduceMotion: boolean; onSeen: (stage: number) => void;
  onHatch?: () => void; // 없으면 지금은 깨울 수 없음 (녹음 중에 창이 정지 버튼을 가리지 않게)
}) {
  const { t } = useI18n();
  const eggLine = useEggLine();
  const [taps, setTaps] = useState(0);
  const [asked, setAsked] = useState(false); // 알을 눌러서 알 이야기를 하는 중
  const friend = pet.friend ? animalOf(pet.friend) : null;
  const stage = petStage(pet, days);
  const left = daysToGrow(stage, days);
  const missed = pet.welcome === today;
  const grew = !friend && stage > pet.seen;
  const glad = missed || grew;
  const hasEgg = egg.state !== 'none' && egg.state !== 'all';
  const eggNews = egg.state === 'ready' || egg.fresh;
  const me = useHop(glad, reduceMotion);
  const eggHop = useHop(eggNews && !glad, reduceMotion);

  const growth = friend ? t('연습한 날 {n}일! 계속 같이해요', { n: days })
    : left === null ? t('다 자랐어요! 연습한 날 {n}일', { n: days }) : t('{n}일 더 연습하면 자라요', { n: left });
  const lines = friend ? [friend.hello, ...SAYS] : SAYS;
  const say = missed ? t('보고 싶었어요! 다시 와 줘서 고마워요 💛')
    : grew ? t('저 이만큼 자랐어요! 고마워요 🎉')
    : hasEgg && (asked || (taps === 0 && eggNews)) ? eggLine(egg)
    : taps === 0 ? growth
    : !friend && stage < 2 ? (taps % 2 ? t('콩콩! 알 속에서 소리가 나요') : growth)
    : taps % 3 === 0 ? growth : t(lines[(taps - Math.floor(taps / 3) - 1) % lines.length]);

  return (
    <View style={s.row}>
      <Pressable style={s.me} accessibilityRole="button" accessibilityLabel={`${friend ? t(stampName(friend.id)) : t('내 비둘기')}: ${say}`}
        onPress={() => { setAsked(false); if (glad) onSeen(stage); else setTaps((n) => n + 1); me.jump(glad ? 1 : 2); }}>
        <Animated.View style={me.style}>
          <Image source={friend ? PAL_ART[friend.id] : PET_ART[stage]} style={s.pet} resizeMode="contain" accessibilityIgnoresInvertColors />
        </Animated.View>
        <View style={[s.bubble, glad && s.glad]}>
          <View style={[s.tail, glad && s.glad]} />
          <CText bold style={s.say}>{say}</CText>
        </View>
      </Pressable>
      {hasEgg && (
        <Pressable accessibilityRole="button" accessibilityLabel={`${t('새 알')}: ${eggLine(egg)}`} hitSlop={6}
          onPress={() => { if (egg.state === 'ready' && onHatch) return onHatch(); setAsked(true); eggHop.jump(1); }}>
          <Animated.View style={eggHop.style}>
            <Image source={EGG_ART} style={s.egg} resizeMode="contain" accessibilityIgnoresInvertColors />
          </Animated.View>
        </Pressable>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12, alignSelf: 'flex-start', maxWidth: '100%' },
  me: { flexDirection: 'row', alignItems: 'center', gap: 12, flexShrink: 1 },
  pet: { width: 68, height: 68 },
  egg: { width: 50, height: 50 },
  bubble: { flexShrink: 1, backgroundColor: colors.card, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  glad: { backgroundColor: '#FFE9A0' },
  tail: { position: 'absolute', left: -7, top: '50%', width: 12, height: 12, marginTop: -4, backgroundColor: colors.card, borderLeftWidth: 2.5, borderBottomWidth: 2.5,
    borderColor: colors.ink, transform: [{ rotate: '45deg' }] },
  say: { fontSize: 17, lineHeight: 21 },
});
