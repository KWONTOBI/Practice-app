// 아래에서 올라오는 창 틀 (휴대폰: 시트 / 웹: 가운데 뜨는 창). 내 계정·설정 창이 같이 씀.
import { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import { CButton, CText } from './crayon';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const WEB = Platform.OS === 'web';

export function Sheet({ visible, onClose, title, children, overlay }: {
  visible: boolean; onClose: () => void; title: string; children: ReactNode; overlay?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Modal visible={visible} animationType={WEB ? 'fade' : 'slide'} presentationStyle={WEB ? undefined : 'pageSheet'} onRequestClose={onClose}
      transparent={WEB}>
      <KeyboardAvoidingView style={s.backdrop} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={s.sheet}>
          <ScrollView keyboardShouldPersistTaps="handled" style={WEB ? { flexGrow: 0 } : undefined} contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
            <View style={s.head}>
              <CText bold style={s.h1} accessibilityRole="header">{title}</CText>
              <CButton label={t('닫기')} small onPress={onClose} color={colors.card} />
            </View>
            {children}
          </ScrollView>
        </View>
        {overlay}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: WEB
    ? { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 12 }
    : { flex: 1, backgroundColor: colors.paper },
  sheet: WEB
    ? { width: '100%', maxWidth: 520, maxHeight: '94%', alignSelf: 'center', backgroundColor: colors.paper, borderRadius: 20, overflow: 'hidden' }
    : { flex: 1, backgroundColor: colors.paper },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 4 },
  h1: { fontSize: 30, flexShrink: 1 },
});
