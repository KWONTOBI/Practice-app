// 처음 설치 후 안내: 넘기는 카드 4장 (건너뛰기 가능). 설정 > "처음 안내 다시 보기"로 다시 볼 수 있음.
import { useState } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText } from './crayon';
import { SideSafe } from './Sheet';
import { colors, crayonPalette } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { ONBOARDING_CARDS } from '../onboarding';

export function Onboarding({ visible, onDone }: { visible: boolean; onDone: () => void }) {
  const { t } = useI18n();
  const [page, setPage] = useState(0);
  // 닫을 때 첫 장으로 되돌려 두면 '다시 보기'도 1장부터 시작
  const done = () => { setPage(0); onDone(); };

  const card = ONBOARDING_CARDS[page];
  const last = page === ONBOARDING_CARDS.length - 1;
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={done} statusBarTranslucent>
      <SideSafe style={s.backdrop}>
        <View style={s.wrap}>
          <View style={s.top}>
            <CText style={s.count} accessibilityLabel={t('{n}/{total}쪽', { n: page + 1, total: ONBOARDING_CARDS.length })}>
              {page + 1} / {ONBOARDING_CARDS.length}
            </CText>
            {!last && <CButton small label={t('건너뛰기')} onPress={done} color={colors.card} />}
          </View>
          <CrayonBox color={colors.card} shadow={crayonPalette[page % crayonPalette.length]} shape={page}>
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={s.body}>
              <CText style={s.icon} accessible={false}>{card.icon}</CText>
              <CText bold style={s.title} accessibilityRole="header">{t(card.title)}</CText>
              <CText style={s.text}>{t(card.body)}</CText>
              {page === 0 && <CText style={s.hint}>🌐 {t('언어는 ⚙️ 설정에서 바꿀 수 있어요.')}</CText>}
            </ScrollView>
          </CrayonBox>
          <View style={s.dots} accessible={false}>
            {ONBOARDING_CARDS.map((c, i) => <View key={c.icon} style={[s.dot, i === page && s.dotOn]} />)}
          </View>
          <View style={s.nav}>
            {page > 0 ? <CButton label={t('이전')} onPress={() => setPage(page - 1)} color={colors.card} style={{ flex: 1 }} /> : <View style={{ flex: 1 }} />}
            <CButton label={last ? `${t('시작하기')} 🎶` : `${t('다음')} →`} onPress={() => (last ? done() : setPage(page + 1))}
              color={last ? colors.green : colors.orange} style={{ flex: 1.4 }} />
          </View>
        </View>
      </SideSafe>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(59,47,47,0.45)', justifyContent: 'center', padding: 18 },
  wrap: { width: '100%', maxWidth: 460, alignSelf: 'center', backgroundColor: colors.paper, borderRadius: 24, padding: 18,
    paddingTop: Platform.OS === 'web' ? 18 : 14, borderWidth: 2.5, borderColor: colors.ink, gap: 14 },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 40 },
  count: { color: colors.inkSoft, fontSize: 17 },
  body: { alignItems: 'center', gap: 10, paddingVertical: 6 },
  icon: { fontSize: 56, lineHeight: 66, fontFamily: undefined },
  title: { fontSize: 26, lineHeight: 31, textAlign: 'center' },
  text: { fontSize: 19, lineHeight: 26, textAlign: 'center' },
  hint: { fontSize: 16, color: colors.inkSoft, textAlign: 'center', marginTop: 4 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5, borderWidth: 2, borderColor: colors.ink },
  dotOn: { backgroundColor: colors.ink, width: 22 },
  nav: { flexDirection: 'row', gap: 10 },
});
