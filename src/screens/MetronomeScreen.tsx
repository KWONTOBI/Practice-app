// 메트로놈 탭: 템포(BPM)·탭 템포·박자표(2/4~7/4)·쪼개기(8분·16분·3연음·6연음)·소리 4종·첫 박 강조
import { Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { CButton, CrayonBox, CText, Label, OptionChips } from '../components/crayon';
import { Knob } from '../components/Knob';
import { ScreenScroll, gap } from '../components/ScreenScroll';
import { TapTempoButton } from '../components/TapTempoButton';
import { colors, wobbly } from '../theme';
import {
  clampMetroBpm, MetronomeSettings, SOUNDS, SUBDIVISIONS, TIME_SIGNATURES,
} from '../metronome/metronome';
import type { MetronomeEngine } from '../metronome/useMetronome';
import { useI18n } from '../i18n/I18nProvider';
import { msg } from '../i18n/fill';
import type { Msg } from '../i18n/messages';

/** 빠르기말 (음악 교과서에 나오는 이름) */
export function tempoName(bpm: number): Msg {
  if (bpm < 60) return msg('라르고 · 아주 느리게');
  if (bpm < 76) return msg('아다지오 · 느리게');
  if (bpm < 108) return msg('안단테 · 걷는 빠르기');
  if (bpm < 120) return msg('모데라토 · 보통 빠르게');
  if (bpm < 156) return msg('알레그로 · 빠르게');
  if (bpm < 176) return msg('비바체 · 아주 빠르게');
  return msg('프레스토 · 매우 빠르게');
}

export function MetronomeScreen({ settings, onChange, engine }: {
  settings: MetronomeSettings; onChange: (s: MetronomeSettings) => void; engine: MetronomeEngine;
}) {
  const { t } = useI18n();
  const set = (p: Partial<MetronomeSettings>) => onChange({ ...settings, ...p });
  const bump = (d: number) => set({ bpm: clampMetroBpm(settings.bpm + d) });

  // 좁은 폰에서는 다섯 칸이 한 줄에 안 들어가 끝이 잘림 → 양옆 단추를 위아래로 쌓음
  const narrow = useWindowDimensions().width < 400;
  const step = (d: number) => (
    <CButton small label={d > 0 ? `+${d}` : `${d}`} color={colors.card} onPress={() => bump(d)}
      accessibilityLabel={d > 0 ? t('{n} 빠르게', { n: d }) : t('{n} 느리게', { n: -d })} />
  );

  const tap = (bpm: number) => set({ bpm: clampMetroBpm(bpm) });

  return (
    <ScreenScroll title={`🥁 ${t('메트로놈')}`} sub={t('박자에 맞춰 연습하면 실력이 쑥쑥!')}>
      <CrayonBox style={gap} shadow={colors.yellow}>
        <View style={s.bpmRow}>
          <View style={[s.bpmSide, narrow && s.bpmStack]}>{step(-10)}{step(-1)}</View>
          <View style={s.bpmBox} accessibilityLabel={t('템포 {n} BPM', { n: settings.bpm })}>
            <CText bold style={s.bpm}>{settings.bpm}</CText>
            <CText style={s.bpmUnit}>BPM</CText>
          </View>
          <View style={[s.bpmSide, narrow && s.bpmStack]}>{step(1)}{step(10)}</View>
        </View>
        <CText style={s.tempoName}>{t(tempoName(settings.bpm))}</CText>

        <Beats settings={settings} current={engine.beat} onToggleAccent={() => set({ accent: !settings.accent })} />

        <View style={s.actions}>
          <CButton label={engine.running ? `■ ${t('멈춤')}` : `▶️ ${t('시작')}`} color={engine.running ? colors.pink : colors.green}
            onPress={engine.toggle} style={{ flex: 1 }} />
          <TapTempoButton label={`👆 ${t('탭 템포')}`} onBpm={tap} style={{ flex: 1 }}
            accessibilityLabel={t('탭 템포: 박자에 맞춰 여러 번 누르세요')} />
        </View>
        <CText style={s.tip}>{t('탭 템포: 노래에 맞춰 톡톡 누를수록 정확해져요. 2초 쉬면 처음부터 다시 재요.')}</CText>
        <View style={{ marginTop: 10 }}>
          <Knob label={`🥁 ${t('메트로놈 음량')}`} value={settings.volume} onChange={(volume) => set({ volume })} />
        </View>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.sky} shape={1}>
        <Label>{t('박자표')}</Label>
        <OptionChips options={TIME_SIGNATURES.map((n) => ({ id: n, label: `${n}/4` }))} value={settings.beatsPerBar}
          onChange={(v) => set({ beatsPerBar: v })} label={t('박자표')} />
        <Label>{t('한 박 쪼개기')}</Label>
        <OptionChips options={SUBDIVISIONS.map((d) => ({ id: d.id, label: `${d.label} ${t(d.sub)}`.trim() }))} value={settings.subdivision}
          onChange={(v) => set({ subdivision: v })} label={t('한 박 쪼개기')} />
        <Label>{t('소리')}</Label>
        <OptionChips options={SOUNDS.map((o) => ({ id: o.id, label: t(o.label) }))} value={settings.sound} onChange={(v) => set({ sound: v })} label={t('소리')} />
        <Label>{t('첫 박 강조 (악센트)')}</Label>
        <OptionChips options={[{ id: 'on', label: `💥 ${t('켜기')}` }, { id: 'off', label: t('끄기') }] as const}
          value={settings.accent ? 'on' : 'off'} onChange={(v) => set({ accent: v === 'on' })} label={t('첫 박 강조')} />
      </CrayonBox>
    </ScreenScroll>
  );
}

/** 박 동그라미: 지금 울리는 박이 커지고 색칠됨. 첫 박을 누르면 강조 켜기/끄기 */
function Beats({ settings, current, onToggleAccent }: { settings: MetronomeSettings; current: number; onToggleAccent: () => void }) {
  const { t } = useI18n();
  return (
    <View style={s.beats} accessibilityLabel={current >= 0 ? t('{n}번째 박', { n: current + 1 }) : t('멈춤')}>
      {Array.from({ length: settings.beatsPerBar }, (_, i) => {
        const on = i === current;
        const accent = i === 0 && settings.accent;
        return (
          <Pressable key={i} onPress={i === 0 ? onToggleAccent : undefined} disabled={i !== 0}
            accessibilityRole={i === 0 ? 'button' : undefined} accessibilityLabel={i === 0 ? `${t('첫 박 강조')} ${settings.accent ? t('끄기') : t('켜기')}` : undefined}
            style={[s.dot, wobbly(i), accent && s.dotAccent, on && (accent ? s.dotOnAccent : s.dotOn)]}>
            <CText bold style={{ fontSize: on ? 24 : 19 }}>{i + 1}</CText>
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bpmRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  bpmSide: { flexDirection: 'row', gap: 6 },
  bpmStack: { flexDirection: 'column' },
  bpmBox: { alignItems: 'center', minWidth: 96 },
  bpm: { fontSize: 64, lineHeight: 70 },
  bpmUnit: { fontSize: 16, color: colors.inkSoft, marginTop: -6 },
  tempoName: { textAlign: 'center', fontSize: 18, color: colors.inkSoft, marginTop: 2, marginBottom: 10 },
  beats: { flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  dot: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 2.5, borderColor: colors.ink, backgroundColor: '#fff' },
  dotAccent: { borderColor: colors.red, borderWidth: 3 },
  dotOn: { backgroundColor: colors.yellow, transform: [{ scale: 1.12 }] },
  dotOnAccent: { backgroundColor: colors.pink, transform: [{ scale: 1.18 }] },
  actions: { flexDirection: 'row', gap: 8 },
  tip: { fontSize: 15, color: colors.inkSoft, marginTop: 8 },
});
