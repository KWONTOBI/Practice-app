// 카운트인 설정 막대(BPM, 4/8박)와 녹음 전 큰 숫자 화면
import { Pressable, StyleSheet, View } from 'react-native';
import { CButton, Chips, CrayonBox, CText } from './crayon';
import { BPM_MAX, BPM_MIN, clampBpm, CountInSettings } from '../countIn';
import { colors, crayonPalette } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export function CountInBar({ value, onChange, onPreview, previewing }: {
  value: CountInSettings; onChange: (s: CountInSettings) => void; onPreview: () => void; previewing: boolean;
}) {
  const { t } = useI18n();
  const bump = (n: number) => onChange({ ...value, bpm: clampBpm(value.bpm + n) });
  return (
    <CrayonBox color={colors.card} shadow={colors.sky} shape={1} style={{ marginBottom: 18 }}>
      <CText bold style={{ fontSize: 20 }}>🥁 {t('녹음 전 박자 세기')}</CText>
      <View style={s.row}>
        <CButton small label="-5" color={colors.card} onPress={() => bump(-5)} accessibilityLabel={t('BPM {n} 내리기', { n: 5 })} disabled={value.bpm <= BPM_MIN} />
        <CButton small label="-1" color={colors.card} onPress={() => bump(-1)} accessibilityLabel={t('BPM {n} 내리기', { n: 1 })} disabled={value.bpm <= BPM_MIN} />
        <View style={s.bpm} accessibilityLabel={`BPM ${value.bpm}`}>
          <CText bold style={{ fontSize: 28, lineHeight: 30 }}>{value.bpm}</CText>
          <CText style={{ fontSize: 14, lineHeight: 14, color: colors.inkSoft }}>BPM</CText>
        </View>
        <CButton small label="+1" color={colors.card} onPress={() => bump(1)} accessibilityLabel={t('BPM {n} 올리기', { n: 1 })} disabled={value.bpm >= BPM_MAX} />
        <CButton small label="+5" color={colors.card} onPress={() => bump(5)} accessibilityLabel={t('BPM {n} 올리기', { n: 5 })} disabled={value.bpm >= BPM_MAX} />
      </View>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Chips items={['4', '8']} value={String(value.beats)} label={t('세는 박자 수')} show={(n) => t('{n}박', { n })}
          onChange={(v) => onChange({ ...value, beats: v === '8' ? 8 : 4 })} />
        <CButton small label={previewing ? `■ ${t('그만')}` : `🔊 ${t('미리 듣기')}`} color={colors.yellow} onPress={onPreview} />
      </View>
    </CrayonBox>
  );
}

// 녹음 전 화면 가운데 큰 숫자. 누르면 취소.
export function CountInOverlay({ beat, total, preview, onCancel }: { beat: number; total: number; preview?: boolean; onCancel: () => void }) {
  const { t } = useI18n();
  return (
    <Pressable style={s.overlay} onPress={onCancel} accessibilityRole="button" accessibilityLabel={t('카운트 취소')}>
      <View style={[s.bubble, { backgroundColor: crayonPalette[(beat - 1 + 6) % crayonPalette.length] }]}>
        <CText bold style={s.num} accessibilityLiveRegion="assertive">{beat > 0 ? beat : '…'}</CText>
      </View>
      <CText bold style={s.hint}>{preview ? t('박자 미리 듣기 ({n}박)', { n: total }) : beat >= total ? t('시작!') : t('{n}박 세고 녹음 시작', { n: total })}</CText>
      <CText style={s.cancel}>{t('화면을 누르면 취소')}</CText>
    </Pressable>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 8 },
  bpm: { minWidth: 64, alignItems: 'center' },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(59,47,47,0.55)', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  bubble: { width: 180, height: 180, borderRadius: 90, borderWidth: 4, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 110, lineHeight: 120 },
  hint: { color: '#fff', fontSize: 26, marginTop: 18 },
  cancel: { color: '#fff', fontSize: 16, marginTop: 6, opacity: 0.8 },
});
