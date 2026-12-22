// 화면 아래 탭 4개 (크레용 버튼 느낌). 추가 설치 없이 직접 만든 탭.
// 1.1 나눔이 켜져 있으면 5번째 탭 🌏 함께가 붙음 (꺼져 있으면 1.0과 똑같이 4개)
import { Pressable, StyleSheet, View } from 'react-native';
import { CText } from './crayon';
import { colors, crayonPalette, MAX_CONTENT_WIDTH, wobbly } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { msg } from '../i18n/fill';
import type { Msg } from '../i18n/messages';
import { SHARING_ENABLED } from '../features';

export type TabId = 'goals' | 'tuner' | 'metronome' | 'player' | 'feed';
const BASE: { id: TabId; icon: string; label: Msg }[] = [
  { id: 'goals', icon: '📒', label: msg('목표') },
  { id: 'tuner', icon: '🎸', label: msg('튜너') },
  { id: 'metronome', icon: '🥁', label: msg('메트로놈') },
  { id: 'player', icon: '🎧', label: msg('플레이어') },
];
export const TABS: { id: TabId; icon: string; label: Msg }[] = SHARING_ENABLED
  ? [...BASE, { id: 'feed', icon: '🌏', label: msg('함께') }]
  : BASE;

// 긴 탭 이름은 글씨를 줄임 (웹은 adjustsFontSizeToFit 가 안 돼서 직접 계산). 한중일 글자는 2칸으로 셈
const WIDE = /[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/;
export function labelFontSize(label: string, base = 15, fit = 10): number {
  const units = [...label].reduce((sum, ch) => sum + (WIDE.test(ch) ? 2 : 1), 0);
  return units <= fit ? base : Math.max(10, Math.floor((base * fit) / units));
}

export function TabBar({ value, onChange, badges }: { value: TabId; onChange: (t: TabId) => void; badges?: Partial<Record<TabId, string>> }) {
  const { t } = useI18n();
  return (
    <View style={s.outer}>
    <View style={s.bar} accessibilityRole="tablist">
      {TABS.map((tab, i) => {
        const on = tab.id === value;
        const badge = badges?.[tab.id];
        // 숫자 배지(받은 친구 요청 수)는 빨간 동그라미 + 화면 읽기에도 숫자를 읽어 줌
        const count = !!badge && /^\d+$/.test(badge);
        return (
          <Pressable key={tab.id} onPress={() => onChange(tab.id)} accessibilityRole="tab" accessibilityState={{ selected: on }}
            accessibilityLabel={count ? `${t(tab.label)} ${badge}` : t(tab.label)}
            style={({ pressed }) => [s.tab, wobbly(i), on && { backgroundColor: crayonPalette[i], borderColor: colors.ink, borderStyle: 'solid' },
              pressed && { transform: [{ scale: 0.94 }] }]}>
            <CText style={s.icon}>{tab.icon}</CText>
            <CText bold={on} style={[s.label, { fontSize: labelFontSize(t(tab.label)) }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t(tab.label)}</CText>
            {!!badge && <CText style={[s.badge, count && s.count]}>{badge}</CText>}
          </Pressable>
        );
      })}
    </View>
    </View>
  );
}

const s = StyleSheet.create({
  outer: { borderTopWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.card },
  bar: { flexDirection: 'row', gap: 6, paddingHorizontal: 10, paddingTop: 6, paddingBottom: 6,
    width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 3, borderWidth: 2, borderColor: 'transparent', minHeight: 52 },
  icon: { fontSize: 22, lineHeight: 26, fontFamily: undefined },
  label: { fontSize: 15, lineHeight: 18 },
  badge: { position: 'absolute', top: -2, right: 4, fontSize: 12, fontFamily: undefined },
  count: { minWidth: 18, paddingHorizontal: 4, borderRadius: 9, overflow: 'hidden', backgroundColor: colors.red, color: '#fff',
    textAlign: 'center', fontWeight: '700', lineHeight: 18 },
});
