// "일일연습 완료!" 도장: 비둘기 그림 + peace 글자. 아주 가끔 숨은 도장(src/stamps.ts). 완료하면 쾅! 찍히는 애니메이션, 아직이면 점선 동그라미.
// 그림(assets/stamp-*.png)은 검은 그림이고, tintColor로 빨간 도장 색을 입힘.
import { useEffect, useState } from 'react';
import { Animated, Image, Platform, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import type { StampKind } from '../stamps';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const useNative = Platform.OS !== 'web';

export function Stamp({ done, kind = 'dove', animate, reduceMotion }: { done: boolean; kind?: StampKind; animate: boolean; reduceMotion: boolean }) {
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
    <Animated.View accessibilityLabel={t('일일연습 완료 도장') + (kind === 'dove' ? '' : `: ${kind === 'monster' ? t('괴수') : t('벌꿀오소리')}`)} style={[s.circle, s.stamp, { opacity: v, transform: [{ scale }, { rotate: '-14deg' }] }]}>
      <View style={s.inner}>
        <Image source={ART[kind]} style={s.dove} resizeMode="contain" accessibilityIgnoresInvertColors />
        {/* peace는 앱 이름(Practice and peace)에서 온 글자라 번역하지 않음 */}
        <CText bold style={s.text} numberOfLines={1}>peace</CText>
      </View>
    </Animated.View>
  );
}

const ART = {
  dove: require('../../assets/stamp-dove.png'),
  monster: require('../../assets/stamp-monster.png'),
  badger: require('../../assets/stamp-badger.png'),
};
const SIZE = 76;
const s = StyleSheet.create({
  circle: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  empty: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.inkSoft, opacity: 0.6 },
  emptyText: { fontSize: 15, textAlign: 'center', color: colors.inkSoft, lineHeight: 16 },
  stamp: { borderWidth: 3.5, borderColor: colors.red, backgroundColor: 'rgba(255,255,255,0.4)' },
  inner: { width: SIZE - 14, height: SIZE - 14, borderRadius: (SIZE - 14) / 2, borderWidth: 1.5, borderColor: colors.red,
    alignItems: 'center', justifyContent: 'center' },
  dove: { width: 40, height: 33, tintColor: colors.red, marginTop: -2 },
  text: { color: colors.red, fontSize: 16, lineHeight: 17, textAlign: 'center', marginTop: -1 },
});
