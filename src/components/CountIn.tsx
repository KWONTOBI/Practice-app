// 녹음 메트로놈 설정 막대: BPM, 카운트인(1·2마디), 박자표, 한 박 쪼개기(3연음·6연음 등), 소리, 녹음 중에도 울리기, 음량
// + 녹음 전 화면 가운데 큰 숫자
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText, Label, OptionChips } from './crayon';
import { BPM_MAX, BPM_MIN, clampBpm, CLICK_VOLUMES, COUNT_BARS, CountInSettings } from '../countIn';
import { SOUNDS, SUBDIVISIONS, TIME_SIGNATURES } from '../metronome/metronome';
import { colors, crayonPalette } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export function CountInBar({ value, onChange, onPreview, previewing }: {
  value: CountInSettings; onChange: (s: CountInSettings) => void; onPreview: () => void; previewing: boolean;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const set = (p: Partial<CountInSettings>) => onChange({ ...value, ...p });
  const bump = (n: number) => set({ bpm: clampBpm(value.bpm + n) });
  const sub = SUBDIVISIONS.find((d) => d.id === value.subdivision);
  const summary = [
    `${value.beatsPerBar}/4`,
    sub ? `${sub.label} ${t(sub.sub)}`.trim() : '',
    t('{n}마디 세고 녹음', { n: value.bars }),
    value.click ? `🔊 ${t('녹음 중에도 울림')}` : `🔇 ${t('녹음 중엔 조용')}`,
  ].filter(Boolean).join(' · ');
  return (
    <CrayonBox color={colors.card} shadow={colors.sky} shape={1} style={{ marginBottom: 18 }}>
      <CText bold style={{ fontSize: 20 }}>🥁 {t('녹음 메트로놈')}</CText>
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
      {!open && <CText style={s.summary}>{summary}</CText>}
      {open && (
        <View style={{ marginTop: 6 }}>
          <Label>{t('박자표')}</Label>
          <OptionChips options={TIME_SIGNATURES.map((n) => ({ id: n, label: `${n}/4` }))} value={value.beatsPerBar}
            onChange={(v) => set({ beatsPerBar: v })} label={t('박자표')} />
          <Label>{t('한 박 쪼개기')}</Label>
          <OptionChips options={SUBDIVISIONS.map((d) => ({ id: d.id, label: `${d.label} ${t(d.sub)}`.trim() }))} value={value.subdivision}
            onChange={(v) => set({ subdivision: v })} label={t('한 박 쪼개기')} />
          <Label>{t('녹음 전에 세기')}</Label>
          <OptionChips options={COUNT_BARS.map((n) => ({ id: n, label: t('{n}마디', { n }) }))} value={value.bars}
            onChange={(v) => set({ bars: v })} label={t('녹음 전에 세기')} />
          <Label>{t('녹음 중에도 울리기')}</Label>
          <OptionChips options={[{ id: 'on', label: t('켜기') }, { id: 'off', label: t('끄기') }] as const} value={value.click ? 'on' : 'off'}
            onChange={(v) => set({ click: v === 'on' })} label={t('녹음 중에도 울리기')} />
          <CText style={s.note}>{t('이어폰을 끼면 메트로놈 소리가 녹음에 섞이지 않아요. 스피커로 들으면 같이 녹음돼요.')}</CText>
          <Label>{t('음량')}</Label>
          <OptionChips options={CLICK_VOLUMES.map((v) => ({ id: v, label: `${Math.round(v * 100)}%` }))} value={value.volume}
            onChange={(v) => set({ volume: v })} label={t('음량')} />
          <Label>{t('소리')}</Label>
          <OptionChips options={SOUNDS.map((o) => ({ id: o.id, label: t(o.label) }))} value={value.sound} onChange={(v) => set({ sound: v })} label={t('소리')} />
        </View>
      )}
      <View style={[s.row, { justifyContent: 'space-between', flexWrap: 'wrap' }]}>
        <CButton small label={open ? `▲ ${t('접기')}` : `⚙️ ${t('박자·소리 설정')}`} color={colors.card} onPress={() => setOpen(!open)} />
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
  summary: { fontSize: 15, color: colors.inkSoft, marginTop: 6 },
  note: { fontSize: 14, color: colors.inkSoft, marginTop: -2, marginBottom: 6 },
  overlay: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(59,47,47,0.55)', alignItems: 'center', justifyContent: 'center', zIndex: 50 },
  bubble: { width: 180, height: 180, borderRadius: 90, borderWidth: 4, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' },
  num: { fontSize: 110, lineHeight: 120 },
  hint: { color: '#fff', fontSize: 26, marginTop: 18 },
  cancel: { color: '#fff', fontSize: 16, marginTop: 6, opacity: 0.8 },
});
