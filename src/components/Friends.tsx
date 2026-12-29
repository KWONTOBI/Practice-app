// 🥚 알에서 태어난 친구들: 그림, 알 깨우는 창(HatchShow), 도장 앨범의 '내 친구들' 쪽(FriendsPage). 규칙은 src/hatch.ts
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText } from './crayon';
import { twoLines } from './Stamp';
import { ANIMALS, animalOf, TIERS, type AnimalId, type Egg } from '../hatch';
import { stampName, type StampBook } from '../stamps';
import { petStage, type Pet } from '../pet';
import { colors, wobbly } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const useNative = Platform.OS !== 'web';
/** 내 비둘기가 자라는 모습 */
export const PET_ART = [
  require('../../assets/pet-0.png'), require('../../assets/pet-1.png'), require('../../assets/pet-2.png'),
  require('../../assets/pet-3.png'), require('../../assets/pet-4.png'), require('../../assets/pet-5.png'),
];
/** 알에서 태어난 동물 (그림을 만드는 곳: store/art/animals.cjs) */
export const PAL_ART: Record<AnimalId, number> = {
  penguin: require('../../assets/pal-penguin.png'),
  ostrich: require('../../assets/pal-ostrich.png'),
  cerberus: require('../../assets/pal-cerberus.png'),
  hoot: require('../../assets/pal-hoot.png'),
  pelican: require('../../assets/pal-pelican.png'),
  raptor: require('../../assets/pal-raptor.png'),
  dodo: require('../../assets/pal-dodo.png'),
  monster: require('../../assets/pal-monster.png'),
  centaur: require('../../assets/pal-centaur.png'),
  phoenix: require('../../assets/pal-phoenix.png'),
};
export const EGG_ART = require('../../assets/pal-egg.png');
const CRACK_ART = require('../../assets/pal-crack.png');
const KNOCKS = 3; // 세 번 두드리면 깨어남

/** 알의 지금 상태를 한마디로 */
export function useEggLine() {
  const { t } = useI18n();
  return (egg: Egg) =>
    egg.state === 'ready' ? t('알이 들썩들썩! 알을 눌러 보세요 🥚')
    : egg.state === 'wait' ? t('알이 깨어날 준비를 마쳤어요. 도장에서 새 동물을 만나면 태어나요')
    : egg.state === 'warm' ? (egg.fresh ? t('새 알이 찾아왔어요! {n}일 더 연습하면 깨어나요', { n: egg.left }) : t('알이 따뜻해지고 있어요. {n}일 더 연습하면 깨어나요', { n: egg.left }))
    : egg.state === 'none' ? t('새 알이 올 때까지 연습할 날: {n}일', { n: egg.left })
    : t('모두 태어났어요! 대단해요 🎉');
}

/** 알 깨우기: 세 번 두드리면 태어남. onHatch가 뽑아서 저장까지 하고 알려 줌 (창을 닫거나 앱을 꺼도 다시 뽑을 수 없음) */
export function HatchShow({ reduceMotion, onHatch, onChoose, onClose }: { reduceMotion: boolean; onHatch: () => AnimalId | null; onChoose: (id: AnimalId) => void; onClose: () => void }) {
  const { t } = useI18n();
  const [knocks, setKnocks] = useState(0);
  const [born, setBorn] = useState<AnimalId | null>(null);
  const [v] = useState(() => new Animated.Value(0));
  const knock = () => {
    if (born) return;
    if (knocks + 1 < KNOCKS) {
      setKnocks(knocks + 1);
      if (reduceMotion) return;
      v.setValue(0);
      Animated.timing(v, { toValue: 1, duration: 420, easing: Easing.linear, useNativeDriver: useNative }).start();
      return;
    }
    const id = onHatch();
    if (!id) return onClose();
    setBorn(id);
  };
  useEffect(() => {
    if (!born) return;
    AccessibilityInfo.announceForAccessibility(`${t('알에서 태어났어요!')} ${t(stampName(born))}`);
    v.setValue(reduceMotion ? 1 : 0);
    if (!reduceMotion) Animated.spring(v, { toValue: 1, friction: 4, tension: 60, useNativeDriver: useNative }).start();
  }, [born, reduceMotion, t, v]);

  const wobble = v.interpolate({ inputRange: [0, 0.2, 0.4, 0.6, 0.8, 1], outputRange: ['0deg', '-14deg', '12deg', '-8deg', '5deg', '0deg'] });
  return (
    // 작은 폰이나 큰 글씨에서도 단추까지 밀어서 볼 수 있게
    <ScrollView style={s.dim} contentContainerStyle={s.center} accessibilityViewIsModal>
      <View style={s.card}>
        {born ? (
          <>
            <CText style={s.small}>{t('알에서 태어났어요!')}</CText>
            <CText bold style={s.title} accessibilityRole="header">{TIERS[animalOf(born).tier]} {t(stampName(born))}</CText>
            <Animated.View style={{ transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) }] }}>
              <Image source={PAL_ART[born]} style={s.big} resizeMode="contain" accessibilityIgnoresInvertColors />
            </Animated.View>
            <CText bold style={s.hello}>“{t(animalOf(born).hello)}”</CText>
            <View style={s.buttons}>
              <CButton label={t('같이 연습하기')} onPress={() => { onChoose(born); onClose(); }} color={colors.yellow} />
              <CButton label={t('닫기')} onPress={onClose} color={colors.card} />
            </View>
            <CText style={s.small}>{t('📖 도장 앨범의 내 친구들에서 언제든 바꿀 수 있어요')}</CText>
          </>
        ) : (
          <>
            <CText bold style={s.title} accessibilityRole="header">{t('톡톡 두드려 깨워 주세요')}</CText>
            <Pressable onPress={knock} accessibilityRole="button" accessibilityLabel={`${t('새 알')} ${knocks}/${KNOCKS}`}>
              <Animated.View style={{ transform: [{ rotate: wobble }] }}>
                <Image source={knocks ? CRACK_ART : EGG_ART} style={s.big} resizeMode="contain" accessibilityIgnoresInvertColors />
              </Animated.View>
            </Pressable>
            <CButton label={t('닫기')} small onPress={onClose} color={colors.card} />
          </>
        )}
      </View>
    </ScrollView>
  );
}

/** 도장 앨범의 '내 친구들': 알이 얼마나 따뜻한지 + 태어난 동물 고르기 (못 만난 동물은 그림자와 ?) */
export function FriendsPage({ pet, days, egg, warmth, book, onChoose }: { pet: Pet; days: number; egg: Egg; warmth: number; book: StampBook; onChoose: (id: AnimalId | null) => void }) {
  const { t } = useI18n();
  const line = useEggLine();
  const born = pet.hatched ?? [];
  const warming = egg.state === 'warm' || egg.state === 'ready' || egg.state === 'wait';
  const pal = (id: AnimalId | null, name: string, art: number, tier?: string) => {
    const on = (pet.friend ?? null) === id;
    return (
      <Pressable key={id ?? 'dove'} onPress={() => onChoose(id)} style={[s.cell, wobbly(1), on && s.on]} accessibilityRole="radio" accessibilityState={{ selected: on }}
        aria-checked={Platform.OS === 'web' ? on : undefined} accessibilityLabel={name}>
        <Image source={art} style={s.art} resizeMode="contain" accessibilityIgnoresInvertColors />
        {tier && <CText style={s.tier}>{tier}</CText>}
        <CText bold style={s.name}>{twoLines(name)}</CText>
      </Pressable>
    );
  };
  return (
    <>
      <CrayonBox color={colors.card} shadow={colors.purple} style={{ marginTop: 14 }}>
        <View style={s.eggRow}>
          <Image source={EGG_ART} style={[s.egg, !warming && s.faint]} resizeMode="contain" accessibilityIgnoresInvertColors />
          <View style={{ flex: 1 }}>
            <CText bold style={s.line}>{line(egg)}</CText>
            {warming && (
              <View accessible accessibilityLabel={`${t('알의 따뜻함')} ${Math.round(warmth * 100)}%`}>
                <CText style={s.note}>🔥 {t('알의 따뜻함')}</CText>
                <View style={s.bar}><View style={[s.fill, { width: `${warmth * 100}%` }]} /></View>
              </View>
            )}
          </View>
        </View>
      </CrayonBox>

      <CrayonBox color={colors.card} shadow={colors.green} style={{ marginTop: 14 }}>
        <CText bold style={s.section}>{t('누구와 같이 연습할까요?')}</CText>
        <CText style={[s.note, { textAlign: 'center' }]}>{t('🌱 친근한 · ⭐ 멋진 · 💎 귀한 · 🔥 전설')}</CText>
        <View style={s.grid}>
          {pal(null, t('내 비둘기'), PET_ART[petStage(pet, days)])}
          {ANIMALS.map(({ id, tier }) => {
            const name = t(stampName(id));
            if (born.some((h) => h.id === id)) return pal(id, name, PAL_ART[id], TIERS[tier]);
            const met = !!book[id];
            return (
              <View key={id} style={s.cell} accessible accessibilityLabel={met ? `${name}: ${t('도장에서 만났어요')}` : t('아직 못 만난 동물')}>
                <View>
                  <Image source={PAL_ART[id]} style={[s.art, s.shadow]} resizeMode="contain" accessibilityIgnoresInvertColors />
                  {!met && <View style={s.qBox}><CText bold style={s.q}>?</CText></View>}
                </View>
                <CText style={s.tier}>{TIERS[tier]}</CText>
                <CText bold style={s.name}>{met ? twoLines(name) : '???'}</CText>
                {met && <CText style={s.met}>{t('도장에서 만났어요')}</CText>}
              </View>
            );
          })}
        </View>
      </CrayonBox>
      <View style={s.notes}>
        <CText style={s.note}>{t('도장에서 만난 동물만 알에서 태어나요. 알이 따뜻할수록 귀한 동물이 나올 가능성이 커져요.')}</CText>
        <CText style={s.note}>{t('알은 연습하고 녹음할수록 따뜻해져요. 하루에 연습 30분, 녹음 2개까지만 세니까 무리하지 않아도 돼요. 쉬어도 알은 그대로 기다려요.')}</CText>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(30,20,20,0.6)' },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 16 },
  card: { width: '100%', maxWidth: 400, alignItems: 'center', gap: 10, backgroundColor: colors.paper, borderWidth: 3, borderColor: colors.ink, borderRadius: 22, padding: 18 },
  title: { fontSize: 24, lineHeight: 29, textAlign: 'center' },
  small: { fontSize: 16, lineHeight: 20, color: colors.inkSoft, textAlign: 'center' },
  hello: { fontSize: 19, lineHeight: 24, textAlign: 'center' },
  big: { width: 190, height: 190 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  eggRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  egg: { width: 64, height: 64 },
  faint: { opacity: 0.35 },
  line: { fontSize: 18, lineHeight: 22 },
  bar: { height: 14, borderRadius: 7, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.paper, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.orange },
  note: { fontSize: 16, lineHeight: 20, color: colors.inkSoft, marginTop: 4 },
  notes: { marginTop: 12, paddingHorizontal: 4 },
  section: { fontSize: 20, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 4, rowGap: 10, marginTop: 10 },
  cell: { width: 90, alignItems: 'center', paddingVertical: 6, // 폰에서 한 줄에 세 마리
    borderWidth: 2.5, borderColor: 'transparent' },
  on: { backgroundColor: colors.yellow, borderColor: colors.ink },
  art: { width: 76, height: 76 },
  shadow: { tintColor: colors.ink, opacity: 0.8 },
  qBox: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  q: { fontSize: 38, lineHeight: 44, color: colors.yellow },
  tier: { position: 'absolute', top: 2, left: 2, fontSize: 15, lineHeight: 20 },
  name: { fontSize: 14, lineHeight: 17, textAlign: 'center', marginTop: 4 },
  met: { fontSize: 12, lineHeight: 15, textAlign: 'center', color: colors.inkSoft, marginHorizontal: -6 },
});
