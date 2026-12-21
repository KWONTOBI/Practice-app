// "일일수련 완료!" 도장. 완료하면 쾅! 찍히는 애니메이션, 아직이면 점선 동그라미.
import { useEffect, useState } from 'react';
import { Animated, Platform, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const useNative = Platform.OS !== 'web';

export function Stamp({ done, animate, reduceMotion }: { done: boolean; animate: boolean; reduceMotion: boolean }) {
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
    <Animated.View accessibilityLabel={t('일일수련 완료 도장')} style={[s.circle, s.stamp, { opacity: v, transform: [{ scale }, { rotate: '-14deg' }] }]}>
      <View style={s.inner}>
        <CText bold style={s.text} adjustsFontSizeToFit numberOfLines={3}>{t('일일수련\n완료!')}</CText>
      </View>
    </Animated.View>
  );
}

const SIZE = 76;
const s = StyleSheet.create({
  circle: { width: SIZE, height: SIZE, borderRadius: SIZE / 2, alignItems: 'center', justifyContent: 'center' },
  empty: { borderWidth: 2, borderStyle: 'dashed', borderColor: colors.inkSoft, opacity: 0.6 },
  emptyText: { fontSize: 15, textAlign: 'center', color: colors.inkSoft, lineHeight: 16 },
  stamp: { borderWidth: 3.5, borderColor: colors.red, backgroundColor: 'rgba(255,255,255,0.4)' },
  inner: { width: SIZE - 14, height: SIZE - 14, borderRadius: (SIZE - 14) / 2, borderWidth: 1.5, borderColor: colors.red,
    alignItems: 'center', justifyContent: 'center' },
  text: { color: colors.red, fontSize: 15, lineHeight: 17, textAlign: 'center', letterSpacing: -1 },
});
