// 카운트인 설정 막대(BPM, 4/8박)와 녹음 전 큰 숫자 화면
import { Pressable, StyleSheet, View } from 'react-native';
import { CButton, Chips, CrayonBox, CText } from './crayon';
import { BPM_MAX, BPM_MIN, clampBpm, CountInSettings } from '../countIn';
import { colors, crayonPalette } from '../theme';

export function CountInBar({ value, onChange, onPreview, previewing }: {
  value: CountInSettings; onChange: (s: CountInSettings) => void; onPreview: () => void; previewing: boolean;
}) {
  const bump = (n: number) => onChange({ ...value, bpm: clampBpm(value.bpm + n) });
  return (
    <CrayonBox color={colors.card} shadow={colors.sky} shape={1} style={{ marginBottom: 18 }}>
      <CText bold style={{ fontSize: 20 }}>🥁 녹음 전 박자 세기</CText>
      <View style={s.row}>
        <CButton small label="-5" color={colors.card} onPress={() => bump(-5)} accessibilityLabel="BPM 5 내리기" disabled={value.bpm <= BPM_MIN} />
        <CButton small label="-1" color={colors.card} onPress={() => bump(-1)} accessibilityLabel="BPM 1 내리기" disabled={value.bpm <= BPM_MIN} />
        <View style={s.bpm} accessibilityLabel={`BPM ${value.bpm}`}>
          <CText bold style={{ fontSize: 28, lineHeight: 30 }}>{value.bpm}</CText>
          <CText style={{ fontSize: 14, lineHeight: 14, color: colors.inkSoft }}>BPM</CText>
        </View>
        <CButton small label="+1" color={colors.card} onPress={() => bump(1)} accessibilityLabel="BPM 1 올리기" disabled={value.bpm >= BPM_MAX} />
        <CButton small label="+5" color={colors.card} onPress={() => bump(5)} accessibilityLabel="BPM 5 올리기" disabled={value.bpm >= BPM_MAX} />
      </View>
      <View style={[s.row, { justifyContent: 'space-between' }]}>
        <Chips items={['4박', '8박']} value={`${value.beats}박`} label="세는 박자 수"
          onChange={(v) => onChange({ ...value, beats: v === '8박' ? 8 : 4 })} />
        <CButton small label={previewing ? '■ 그만' : '🔊 미리 듣기'} color={colors.yellow} onPress={onPreview} />
      </View>
    </CrayonBox>
  );
}

// 녹음 전 화면 가운데 큰 숫자. 누르면 취소.
export function CountInOverlay({ beat, total, preview, onCancel }: { beat: number; total: number; preview?: boolean; onCancel: () => void }) {
  return (
    <Pressable style={s.overlay} onPress={onCancel} accessibilityRole="button" accessibilityLabel="카운트 취소">
      <View style={[s.bubble, { backgroundColor: crayonPalette[(beat - 1 + 6) % crayonPalette.length] }]}>
        <CText bold style={s.num} accessibilityLiveRegion="assertive">{beat > 0 ? beat : '…'}</CText>
      </View>
      <CText bold style={s.hint}>{preview ? `박자 미리 듣기 (${total}박)` : beat >= total ? '시작!' : `${total}박 세고 녹음 시작`}</CText>
      <CText style={s.cancel}>화면을 누르면 취소</CText>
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
