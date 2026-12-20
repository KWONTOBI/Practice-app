// 메트로놈 탭: 템포(BPM)·탭 템포·박자표(2/4~7/4)·쪼개기(8분·16분·셋잇단·육연음)·소리 4종·첫 박 강조
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText, Label, OptionChips } from '../components/crayon';
import { ScreenScroll, gap } from '../components/ScreenScroll';
import { colors, wobbly } from '../theme';
import {
  clampMetroBpm, MetronomeSettings, SOUNDS, SUBDIVISIONS, tapTempo, TIME_SIGNATURES,
} from '../metronome/metronome';
import type { MetronomeEngine } from '../metronome/useMetronome';

/** 빠르기말 (음악 교과서에 나오는 이름) */
export function tempoName(bpm: number) {
  if (bpm < 60) return '라르고 · 아주 느리게';
  if (bpm < 76) return '아다지오 · 느리게';
  if (bpm < 108) return '안단테 · 걷는 빠르기';
  if (bpm < 120) return '모데라토 · 보통 빠르게';
  if (bpm < 156) return '알레그로 · 빠르게';
  if (bpm < 176) return '비바체 · 아주 빠르게';
  return '프레스토 · 매우 빠르게';
}

export function MetronomeScreen({ settings, onChange, engine }: {
  settings: MetronomeSettings; onChange: (s: MetronomeSettings) => void; engine: MetronomeEngine;
}) {
  const [taps, setTaps] = useState<number[]>([]);
  const set = (p: Partial<MetronomeSettings>) => onChange({ ...settings, ...p });
  const bump = (d: number) => set({ bpm: clampMetroBpm(settings.bpm + d) });

  const tap = () => {
    const r = tapTempo(taps, Date.now());
    setTaps(r.taps);
    if (r.bpm) set({ bpm: r.bpm });
  };

  return (
    <ScreenScroll title="🥁 메트로놈" sub="박자에 맞춰 연습하면 실력이 쑥쑥!">
      <CrayonBox style={gap} shadow={colors.yellow}>
        <View style={s.bpmRow}>
          <CButton small label="-10" color={colors.card} onPress={() => bump(-10)} accessibilityLabel="10 느리게" />
          <CButton small label="-1" color={colors.card} onPress={() => bump(-1)} accessibilityLabel="1 느리게" />
          <View style={s.bpmBox} accessibilityLabel={`템포 ${settings.bpm} BPM`}>
            <CText bold style={s.bpm}>{settings.bpm}</CText>
            <CText style={s.bpmUnit}>BPM</CText>
          </View>
          <CButton small label="+1" color={colors.card} onPress={() => bump(1)} accessibilityLabel="1 빠르게" />
          <CButton small label="+10" color={colors.card} onPress={() => bump(10)} accessibilityLabel="10 빠르게" />
        </View>
        <CText style={s.tempoName}>{tempoName(settings.bpm)}</CText>

        <Beats settings={settings} current={engine.beat} onToggleAccent={() => set({ accent: !settings.accent })} />

        <View style={s.actions}>
          <CButton label={engine.running ? '■ 멈춤' : '▶️ 시작'} color={engine.running ? colors.pink : colors.green}
            onPress={engine.toggle} style={{ flex: 1 }} />
          <CButton label="👆 탭 템포" color={colors.sky} onPress={tap} style={{ flex: 1 }}
            accessibilityLabel="탭 템포: 박자에 맞춰 여러 번 누르세요" />
        </View>
        <CText style={s.tip}>탭 템포: 노래에 맞춰 4번 이상 톡톡 누르면 빠르기를 찾아줘요.</CText>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.sky} shape={1}>
        <Label>박자표</Label>
        <OptionChips options={TIME_SIGNATURES.map((n) => ({ id: n, label: `${n}/4` }))} value={settings.beatsPerBar}
          onChange={(v) => set({ beatsPerBar: v })} label="박자표" />
        <Label>한 박 쪼개기</Label>
        <OptionChips options={SUBDIVISIONS.map((d) => ({ id: d.id, label: `${d.label} ${d.sub}` }))} value={settings.subdivision}
          onChange={(v) => set({ subdivision: v })} label="한 박 쪼개기" />
        <Label>소리</Label>
        <OptionChips options={SOUNDS} value={settings.sound} onChange={(v) => set({ sound: v })} label="소리" />
        <Label>첫 박 강조 (악센트)</Label>
        <OptionChips options={[{ id: 'on', label: '💥 켜기' }, { id: 'off', label: '끄기' }] as const}
          value={settings.accent ? 'on' : 'off'} onChange={(v) => set({ accent: v === 'on' })} label="첫 박 강조" />
      </CrayonBox>
    </ScreenScroll>
  );
}

/** 박 동그라미: 지금 울리는 박이 커지고 색칠됨. 첫 박을 누르면 강조 켜기/끄기 */
function Beats({ settings, current, onToggleAccent }: { settings: MetronomeSettings; current: number; onToggleAccent: () => void }) {
  return (
    <View style={s.beats} accessibilityLabel={current >= 0 ? `${current + 1}박` : '멈춤'}>
      {Array.from({ length: settings.beatsPerBar }, (_, i) => {
        const on = i === current;
        const accent = i === 0 && settings.accent;
        return (
          <Pressable key={i} onPress={i === 0 ? onToggleAccent : undefined} disabled={i !== 0}
            accessibilityRole={i === 0 ? 'button' : undefined} accessibilityLabel={i === 0 ? `첫 박 강조 ${settings.accent ? '끄기' : '켜기'}` : undefined}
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
