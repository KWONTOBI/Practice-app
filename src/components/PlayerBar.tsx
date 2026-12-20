// 녹음 듣기 조절: 5초 뒤로 / 재생·일시정지 / 5초 앞으로, 진행 막대, 속도 조절
import { StyleSheet, View } from 'react-native';
import { CButton, CText } from './crayon';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5];
export const SKIP_SECONDS = 5;
export const fmt = (sec: number) => {
  const t = Number.isFinite(sec) && sec > 0 ? sec : 0;
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};

export function PlayerBar({ playing, current, duration, rate, onToggle, onSkip, onRate }: {
  playing: boolean; current: number; duration: number; rate: number;
  onToggle: () => void; onSkip: (sec: number) => void; onRate: (r: number) => void;
}) {
  const { t } = useI18n();
  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  return (
    <View style={s.wrap}>
      <View style={s.row}>
        <CButton small label={`⏪ ${t('{n}초', { n: SKIP_SECONDS })}`} color={colors.sky} onPress={() => onSkip(-SKIP_SECONDS)}
          accessibilityLabel={t('{n}초 뒤로', { n: SKIP_SECONDS })} />
        <CButton label={playing ? `⏸ ${t('멈춤')}` : `▶️ ${t('듣기')}`} color={colors.green} onPress={onToggle} shape={0} />
        <CButton small label={`${t('{n}초', { n: SKIP_SECONDS })} ⏩`} color={colors.sky} onPress={() => onSkip(SKIP_SECONDS)}
          accessibilityLabel={t('{n}초 앞으로', { n: SKIP_SECONDS })} />
      </View>
      <View style={s.track} accessibilityLabel={t('재생 위치 {now} / {total}', { now: fmt(current), total: fmt(duration) })}>
        <View style={[s.fill, { width: `${pct}%` }]} />
      </View>
      <CText style={s.time}>{fmt(current)} / {fmt(duration)}</CText>
      <View style={[s.row, { flexWrap: 'wrap' }]}>
        <CText style={{ fontSize: 16, color: colors.inkSoft }}>{t('속도')}</CText>
        {SPEEDS.map((r) => (
          <CButton key={r} small label={`${r}x`} onPress={() => onRate(r)} accessibilityLabel={t('{n}배속', { n: r })}
            color={r === rate ? colors.yellow : colors.card} shape={r * 4} />
        ))}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 10, gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  track: { height: 12, borderWidth: 2, borderColor: colors.ink, borderRadius: 8, backgroundColor: '#fff', overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.green },
  time: { fontSize: 15, color: colors.inkSoft, textAlign: 'right' },
});
