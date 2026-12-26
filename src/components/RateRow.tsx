// 노래 속도 한 줄 (50~150%). 플레이어 탭과 목표 화면의 🎧 칸이 같이 씀
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { CButton, CText, Label } from './crayon';
import type { SetRate } from '../player/backingStore';
import { clampRate, RATE_MAX, RATE_MIN } from '../player/practice';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export function RateRow({ rate, setRate }: { rate: number; setRate: SetRate }) {
  const { t } = useI18n();
  const slim = useWindowDimensions().width < 360; // 좁은 화면에서 +10이 상자 밖으로 안 나가게
  const step = (n: number) => (
    <CButton small label={n > 0 ? `+${n}` : `${n}`} color={colors.card} onPress={() => setRate((r) => clampRate(r + n))}
      style={slim && s.slimButton} disabled={n > 0 ? rate >= RATE_MAX : rate <= RATE_MIN}
      accessibilityLabel={n > 0 ? t('{n}% 빠르게', { n }) : t('{n}% 느리게', { n: -n })} />
  );
  return (
    <>
      <Label>{t('속도 (음 높이는 그대로)')}</Label>
      <View style={[s.row, slim && s.slimRow]}>
        {step(-10)}
        {step(-1)}
        <CText bold style={[s.rate, slim && s.slimRate]} accessibilityLabel={t('속도 {n}퍼센트', { n: rate })}>{rate}%</CText>
        {step(1)}
        {step(10)}
      </View>
    </>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  rate: { fontSize: 36, minWidth: 84, textAlign: 'center' },
  slimRow: { gap: 3 },
  slimButton: { paddingHorizontal: 8 },
  slimRate: { fontSize: 26, minWidth: 62 },
});
