// 노래 속도 한 줄 (50~150%). 플레이어 탭과 목표 화면의 🎧 칸이 같이 씀
import { StyleSheet, View } from 'react-native';
import { CButton, CText, Label, useNarrow } from './crayon';
import type { SetRate } from '../player/backingStore';
import { clampRate, RATE_MAX, RATE_MIN } from '../player/practice';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export function RateRow({ rate, setRate }: { rate: number; setRate: SetRate }) {
  const { t } = useI18n();
  const narrow = useNarrow();
  const step = (n: number) => (
    <CButton small label={n > 0 ? `+${n}` : `${n}`} color={colors.card} onPress={() => setRate((r) => clampRate(r + n))}
      disabled={n > 0 ? rate >= RATE_MAX : rate <= RATE_MIN}
      accessibilityLabel={n > 0 ? t('{n}% 빠르게', { n }) : t('{n}% 느리게', { n: -n })} />
  );
  return (
    <>
      <Label>{t('속도 (음 높이는 그대로)')}</Label>
      <View style={s.row}>
        <View style={[s.side, narrow && s.stack]}>{step(-10)}{step(-1)}</View>
        <CText bold style={s.rate} accessibilityLabel={t('속도 {n}퍼센트', { n: rate })}>{rate}%</CText>
        <View style={[s.side, narrow && s.stack]}>{step(1)}{step(10)}</View>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  side: { flexDirection: 'row', gap: 6 },
  stack: { flexDirection: 'column' },
  rate: { fontSize: 36, minWidth: 84, textAlign: 'center' },
});
