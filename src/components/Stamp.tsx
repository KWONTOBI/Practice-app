// "일일연습 완료!" 도장: 비둘기 그림 + peace 글자. 가끔 숨은 도장(src/stamps.ts). 완료하면 쾅! 찍히는 애니메이션, 아직이면 점선 동그라미.
// 그림(assets/stamp-*.png)은 검은 그림이고, tintColor로 잉크 색을 입힘 (색은 src/stamps.ts, 황금 비둘기는 늘 금색).
import { useEffect, useState } from 'react';
import { Animated, Image, Platform, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { inkInfo, stampName, type Ink, type StampKind } from '../stamps';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const useNative = Platform.OS !== 'web';

/** 긴 한국어 이름이 '비/둘기'처럼 끊기지 않게 마지막 낱말 앞에서 줄바꿈 */
export const twoLines = (name: string) => (/[가-힣]/.test(name) && name.length > 8 ? name.replace(/ (?=\S+$)/, '\n') : name);
export const STAMP_ART: Record<StampKind, number> = {
  dove: require('../../assets/stamp-dove.png'),
  golden: require('../../assets/stamp-dove.png'),
  rocker: require('../../assets/stamp-rocker.png'),
  monster: require('../../assets/stamp-monster.png'),
  badger: require('../../assets/stamp-badger.png'),
  crown: require('../../assets/stamp-crown.png'),
  owl: require('../../assets/stamp-owl.png'),
  santa: require('../../assets/stamp-santa.png'),
  newyear: require('../../assets/stamp-newyear.png'),
  bass: require('../../assets/stamp-bass.png'),
  acoustic: require('../../assets/stamp-acoustic.png'),
  electric: require('../../assets/stamp-electric.png'),
  drums: require('../../assets/stamp-drums.png'),
  piano: require('../../assets/stamp-piano.png'),
  vocal: require('../../assets/stamp-vocal.png'),
  violin: require('../../assets/stamp-violin.png'),
  wind: require('../../assets/stamp-wind.png'),
  seollal: require('../../assets/stamp-seollal.png'),
  chuseok: require('../../assets/stamp-chuseok.png'),
  halloween: require('../../assets/stamp-halloween.png'),
  eagle: require('../../assets/stamp-eagle.png'),
  wolf: require('../../assets/stamp-wolf.png'),
  bear: require('../../assets/stamp-bear.png'),
  tiger: require('../../assets/stamp-tiger.png'),
  lion: require('../../assets/stamp-lion.png'),
  elephant: require('../../assets/stamp-elephant.png'),
  dragon: require('../../assets/stamp-dragon.png'),
  penguin: require('../../assets/stamp-penguin.png'),
  ostrich: require('../../assets/stamp-ostrich.png'),
  cerberus: require('../../assets/stamp-cerberus.png'),
  hoot: require('../../assets/stamp-hoot.png'),
  pelican: require('../../assets/stamp-pelican.png'),
  raptor: require('../../assets/stamp-raptor.png'),
  dodo: require('../../assets/stamp-dodo.png'),
  centaur: require('../../assets/stamp-centaur.png'),
  phoenix: require('../../assets/stamp-phoenix.png'),
};

/** 도장 모양만 (움직임 없음). 도감에서도 씀 */
export function StampFace({ kind, ink: inkId }: { kind: StampKind; ink?: Ink }) {
  const gold = kind === 'golden';
  const ink = gold ? GOLD : inkInfo(inkId).color;
  return (
    <View style={[s.circle, s.stamp, { borderColor: ink }, gold && s.gold]}>
      <View style={[s.inner, { borderColor: ink }]}>
        <Image source={STAMP_ART[kind]} style={[s.art, { tintColor: ink }]} resizeMode="contain" accessibilityIgnoresInvertColors />
        {/* peace는 앱 이름(Practice and peace)에서 온 글자라 번역하지 않음 */}
        <CText bold style={[s.text, { color: ink }]} numberOfLines={1}>peace</CText>
      </View>
    </View>
  );
}

export function Stamp({ done, kind = 'dove', ink, animate, reduceMotion }: { done: boolean; kind?: StampKind; ink?: Ink; animate: boolean; reduceMotion: boolean }) {
  const { t } = useI18n();
  const [v] = useState(() => new Animated.Value(animate && !reduceMotion ? 0 : 1));
  useEffect(() => {
    if (done && animate && !reduceMotion) {
      v.setValue(0);
      Animated.spring(v, { toValue: 1, friction: 4, tension: 120, useNativeDriver: useNative }).start();
    }
  }, [done, animate, reduceMotion, v]);

  if (!done) {
    return (
      <View style={[s.circle, s.empty]} accessibilityLabel={t('아직 도장 없음')}>
        <CText style={s.emptyText} adjustsFontSizeToFit numberOfLines={3}>{t('도장\n받기')}</CText>
      </View>
    );
  }
  const scale = v.interpolate({ inputRange: [0, 1], outputRange: [2.4, 1] });
  return (
    <Animated.View accessibilityLabel={t('일일연습 완료 도장') + (kind === 'dove' ? '' : `: ${t(stampName(kind))}`) + (ink && ink !== 'red' && kind !== 'golden' ? ` (${t(inkInfo(ink).name)})` : '')}
      style={{ opacity: v, transform: [{ scale }, { rotate: '-14deg' }] }}>
      <StampFace kind={kind} ink={ink} />
    </Animated.View>
  );
}

const GOLD = '#B8860B';
export const STAMP_SIZE = 76;
const SIZE = STAMP_SIZE;
const s = StyleSheet.create({
  circle: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  empty: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.inkSoft, opacity: 0.6 },
  emptyText: { fontSize: 15, textAlign: 'center', color: colors.inkSoft, lineHeight: 16 },
  stamp: { borderWidth: 3.5, backgroundColor: 'rgba(255,255,255,0.4)' },
  gold: { backgroundColor: '#FFE9A0' },
  inner: { width: SIZE - 14, height: SIZE - 14, borderRadius: (SIZE - 14) / 2, borderWidth: 1.5, alignItems: 'center', justifyContent: 'center' },
  art: { width: 40, height: 33, marginTop: -2 },
  text: { fontSize: 16, lineHeight: 17, textAlign: 'center', marginTop: -1 },
});
