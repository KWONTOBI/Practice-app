// ⚙️ 설정 창: 언어 고르기 (폰 언어 따라가기 + 14개 언어), 처음 안내 다시 보기, 이 앱을 만든 이유, 약관·개인정보처리방침.
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText } from './crayon';
import { LEGAL_URLS, PURPOSE } from '../onboarding';
import { Sheet } from './Sheet';
import { colors, crayonPalette, wobbly } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { LangChoice, LANGUAGES, languageName } from '../i18n/languages';

export const APP_NAME = 'Practice and peace';

export function SettingsSheet({ visible, onClose, onShowOnboarding }: { visible: boolean; onClose: () => void; onShowOnboarding: () => void }) {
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

      <CrayonBox color={colors.card} shadow={colors.yellow} shape={1} style={s.gap}>
        <CText bold style={s.h2} accessibilityRole="header">📖 {t('처음 안내')}</CText>
        <CText style={s.note}>{t('앱 사용법을 카드 4장으로 다시 볼 수 있어요.')}</CText>
        <CButton label={t('처음 안내 다시 보기')} onPress={onShowOnboarding} color={colors.sky} style={s.btn} />
      </CrayonBox>

      <CrayonBox color={colors.card} shadow={colors.pink} shape={2} style={s.gap}>
        <CText bold style={s.h2} accessibilityRole="header">💛 {t('이 앱을 만든 이유')}</CText>
        {PURPOSE.map((p) => <CText key={p} style={s.purpose}>{t(p)}</CText>)}
      </CrayonBox>

      <CrayonBox color={colors.card} shadow={colors.sky} shape={0} style={s.gap}>
        <CText bold style={s.h2} accessibilityRole="header">📄 {t('약관 및 정책')}</CText>
        <View style={s.links}>
          <CButton small label={t('개인정보처리방침')} onPress={() => Linking.openURL(LEGAL_URLS.privacy)} color={colors.card} />
          <CButton small label={t('이용약관')} onPress={() => Linking.openURL(LEGAL_URLS.terms)} color={colors.card} />
          <CButton small label={t('문의하기')} onPress={() => Linking.openURL(LEGAL_URLS.support)} color={colors.card} />
        </View>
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
  gap: { marginTop: 18 },
  btn: { marginTop: 10 },
  purpose: { fontSize: 18, lineHeight: 26, marginTop: 6 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  about: { textAlign: 'center', color: colors.inkSoft, fontSize: 16, marginTop: 16 },
});
