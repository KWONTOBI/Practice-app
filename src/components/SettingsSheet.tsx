// ⚙️ 설정 창: 언어 고르기 (폰 언어 따라가기 + 14개 언어). 앞으로 다른 설정도 여기에 추가.
import { Pressable, StyleSheet, View } from 'react-native';
import { CrayonBox, CText } from './crayon';
import { Sheet } from './Sheet';
import { colors, crayonPalette, wobbly } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { LangChoice, LANGUAGES, languageName } from '../i18n/languages';

export const APP_NAME = 'Practice and peace';

export function SettingsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, choice, setChoice, deviceLang } = useI18n();
  const options: { id: LangChoice; label: string }[] = [
    { id: 'auto', label: `📱 ${t('폰 언어 따라가기')} (${languageName(deviceLang)})` },
    ...LANGUAGES.map((l) => ({ id: l.code, label: l.name })),
  ];
  return (
    <Sheet visible={visible} onClose={onClose} title={`⚙️ ${t('설정')}`}>
      <CrayonBox color={colors.card} shadow={colors.green}>
        {/* 지금 언어를 못 읽는 사람도 찾을 수 있게 영어 'Language'를 같이 씀 */}
        <CText bold style={s.h2} accessibilityRole="header">🌐 {t('언어')}{t('언어') === 'Language' ? '' : ' · Language'}</CText>
        <View accessibilityRole="radiogroup" style={s.list}>
          {options.map((o, i) => {
            const on = o.id === choice;
            return (
              <Pressable key={o.id} onPress={() => setChoice(o.id)} accessibilityRole="radio" accessibilityState={{ checked: on }}
                accessibilityLanguage={o.id === 'auto' ? undefined : o.id}
                style={({ pressed }) => [s.item, wobbly(i), on && { backgroundColor: crayonPalette[i % crayonPalette.length], borderColor: colors.ink, borderStyle: 'solid' },
                  pressed && { transform: [{ scale: 0.97 }] }]}>
                <CText style={s.mark}>{on ? '●' : '○'}</CText>
                <CText bold={on} style={s.label}>{o.label}</CText>
              </Pressable>
            );
          })}
        </View>
        <CText style={s.note}>{t('번역은 아직 다듬는 중이에요. 어색한 말이 있으면 알려 주세요.')}</CText>
      </CrayonBox>
      <CText style={s.about}>{APP_NAME}</CText>
    </Sheet>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 8 },
  list: { gap: 6 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46, paddingHorizontal: 12, paddingVertical: 6,
    borderWidth: 2, borderColor: colors.inkSoft, borderStyle: 'dashed', backgroundColor: '#fff' },
  mark: { fontSize: 16, width: 18, fontFamily: undefined },
  label: { fontSize: 19, flexShrink: 1 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 10, lineHeight: 19 },
  about: { textAlign: 'center', color: colors.inkSoft, fontSize: 16, marginTop: 16 },
});
