// 녹음 듣기 조절: 재생·일시정지 + 음량 노브 / 진행 막대 / 5초 뒤로·앞으로 / 속도 조절(0.1배씩) / 📦 내보내기(내 녹음만)
import { StyleSheet, View } from 'react-native';
import { CButton, CText } from './crayon';
import { Knob } from './Knob';
import { setListenVolume, useListenVolume } from '../audio/listenVolume';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export const RATE_MIN = 0.5;
export const RATE_MAX = 1.5;
export const RATE_STEP = 0.1;
/** 속도를 0.1배씩 올리거나 내리기 (0.5~1.5배, 소수점 오차 없이) */
export const stepRate = (rate: number, dir: 1 | -1) =>
  Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round((rate + dir * RATE_STEP) * 10) / 10));
export const SKIP_SECONDS = 5;
export const fmt = (sec: number) => {
  const t = Number.isFinite(sec) && sec > 0 ? sec : 0;
  return `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
};

export function PlayerBar({ playing, current, duration, rate, onToggle, onSkip, onRate, onExport }: {
  playing: boolean; current: number; duration: number; rate: number;
  onToggle: () => void; onSkip: (sec: number) => void; onRate: (r: number) => void;
  onExport?: () => void; // 내 녹음일 때만: 📦 녹음 내보내기
}) {
  const { t } = useI18n();
  const volume = useListenVolume();
  const pct = duration > 0 ? Math.min(100, (current / duration) * 100) : 0;
  return (
    <View style={s.wrap}>
      <View style={s.row}>
        <CButton label={playing ? `⏸ ${t('멈춤')}` : `▶️ ${t('듣기')}`} color={colors.green} onPress={onToggle} shape={0} />
        <Knob small label={t('음량')} value={volume} onChange={setListenVolume} color={colors.green} />
      </View>
      <View style={s.track} accessibilityLabel={t('재생 위치 {now} / {total}', { now: fmt(current), total: fmt(duration) })}>
        <View style={[s.fill, { width: `${pct}%` }]} />
      </View>
      <View style={s.row}>
        <CButton small label={`⏪ ${t('{n}초', { n: SKIP_SECONDS })}`} color={colors.sky} onPress={() => onSkip(-SKIP_SECONDS)}
          accessibilityLabel={t('{n}초 뒤로', { n: SKIP_SECONDS })} />
        <CButton small label={`${t('{n}초', { n: SKIP_SECONDS })} ⏩`} color={colors.sky} onPress={() => onSkip(SKIP_SECONDS)}
          accessibilityLabel={t('{n}초 앞으로', { n: SKIP_SECONDS })} />
        <CText style={s.time}>{fmt(current)} / {fmt(duration)}</CText>
      </View>
      <View style={s.row}>
        <CText style={{ fontSize: 16, color: colors.inkSoft }}>{t('속도')}</CText>
        <CButton small label="−0.1" color={colors.card} onPress={() => onRate(stepRate(rate, -1))} disabled={rate <= RATE_MIN}
          accessibilityLabel={t('0.1배 느리게')} />
        <CButton small label={`${rate.toFixed(1)}x`} color={rate === 1 ? colors.card : colors.yellow} onPress={() => onRate(1)}
          accessibilityLabel={t('{n}배속 (누르면 1배속으로)', { n: rate.toFixed(1) })} style={{ minWidth: 64 }} />
        <CButton small label="+0.1" color={colors.card} onPress={() => onRate(stepRate(rate, 1))} disabled={rate >= RATE_MAX}
          accessibilityLabel={t('0.1배 빠르게')} />
      </View>
      {onExport && (
        <View style={s.row}>
          <CButton small label={`📦 ${t('녹음 내보내기')}`} color={colors.card} onPress={onExport} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { marginTop: 10, gap: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
  track: { height: 12, borderWidth: 2, borderColor: colors.ink, borderRadius: 8, backgroundColor: '#fff', overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.green },
  time: { fontSize: 15, color: colors.inkSoft, marginLeft: 'auto' },
});
