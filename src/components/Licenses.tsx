// 📜 오픈소스 라이선스 (설정 창 안에서 바뀌는 쪽). 목록은 store/make-licenses.cjs가 만든 src/licenses.json
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useI18n } from '../i18n/I18nProvider';
import data from '../licenses.json';
import { colors } from '../theme';
import { CButton, CText } from './crayon';

export function Licenses({ onBack }: { onBack: () => void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <>
      <CButton small label={`← ${t('설정')}`} onPress={onBack} color={colors.card} style={{ alignSelf: 'flex-start' }} />
      <CText style={s.intro}>{t('이 앱은 아래 오픈소스 덕분에 만들 수 있었어요. 이름을 누르면 라이선스 원문이 보여요.')}</CText>
      {data.items.map((x) => (
        <View key={x.name} style={s.item}>
          <Pressable onPress={() => setOpen(open === x.name ? null : x.name)} accessibilityRole="button" accessibilityState={{ expanded: open === x.name }} style={s.row}>
            <CText bold style={s.name}>{open === x.name ? '▾' : '▸'} {x.name}</CText>
            <CText style={s.kind}>{x.license}</CText>
          </Pressable>
          {open === x.name && (
            <>
              <Text style={s.link} accessibilityRole="link" onPress={() => Linking.openURL(x.url)}>{x.url}</Text>
              <Text style={s.text} accessibilityLanguage="en">{data.texts[x.t]}</Text>
            </>
          )}
        </View>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 18, lineHeight: 24, marginVertical: 12 },
  item: { borderBottomWidth: 1, borderColor: '#00000018' },
  row: { minHeight: 46, paddingVertical: 8, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 10 },
  name: { fontSize: 18, flexShrink: 1 },
  kind: { fontSize: 15, color: colors.inkSoft },
  link: { fontSize: 13, color: '#1D4ED8', textDecorationLine: 'underline', paddingVertical: 8 },
  text: { fontSize: 12, lineHeight: 17, color: colors.ink, paddingBottom: 14 },
});
