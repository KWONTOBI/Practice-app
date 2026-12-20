// 화면 아래 탭 4개 (크레용 버튼 느낌). 추가 설치 없이 직접 만든 탭.
import { Pressable, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { colors, crayonPalette, wobbly } from '../theme';

export type TabId = 'goals' | 'tuner' | 'metronome' | 'player';
export const TABS: { id: TabId; icon: string; label: string }[] = [
  { id: 'goals', icon: '📒', label: '목표' },
  { id: 'tuner', icon: '🎸', label: '튜너' },
  { id: 'metronome', icon: '🥁', label: '메트로놈' },
  { id: 'player', icon: '🎧', label: '플레이어' },
];

export function TabBar({ value, onChange, badges }: { value: TabId; onChange: (t: TabId) => void; badges?: Partial<Record<TabId, string>> }) {
  return (
    <View style={s.bar} accessibilityRole="tablist">
      {TABS.map((t, i) => {
        const on = t.id === value;
        return (
          <Pressable key={t.id} onPress={() => onChange(t.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            accessibilityLabel={t.label}
            style={({ pressed }) => [s.tab, wobbly(i), on && { backgroundColor: crayonPalette[i], borderColor: colors.ink, borderStyle: 'solid' },
              pressed && { transform: [{ scale: 0.94 }] }]}>
            <CText style={s.icon}>{t.icon}</CText>
            <CText bold={on} style={s.label}>{t.label}</CText>
            {!!badges?.[t.id] && <CText style={s.badge}>{badges[t.id]}</CText>}
          </Pressable>
        );
      })}
    </View>
  );
}

const s = StyleSheet.create({
  bar: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 6, borderTopWidth: 2.5,
    borderColor: colors.ink, backgroundColor: colors.card },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 3, borderWidth: 2, borderColor: 'transparent', minHeight: 52 },
  icon: { fontSize: 22, lineHeight: 26, fontFamily: undefined },
  label: { fontSize: 15, lineHeight: 18 },
  badge: { position: 'absolute', top: -2, right: 4, fontSize: 12, fontFamily: undefined },
});
