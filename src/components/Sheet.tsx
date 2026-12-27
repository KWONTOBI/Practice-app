// 아래에서 올라오는 창 틀 (휴대폰: 시트 / 웹: 가운데 뜨는 창). 내 계정·설정 창이 같이 씀.
import { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { CButton, CText } from './crayon';
import { LockScrollView } from './ScrollLock';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const WEB = Platform.OS === 'web';

/** 창(Modal)의 옆쪽 여백: 접은 iPhone Duo는 시계·카메라 줄이 옆에 있어서 단추를 가림 (다른 폰은 옆이 0이라 그대로).
 *  배경색은 화면 끝까지 칠하고, 안쪽만 비켜 줌 */
export function SideSafe({ style, children }: { style: StyleProp<ViewStyle>; children: ReactNode }) {
  if (Platform.OS !== 'ios') return <View style={style}>{children}</View>;
  return (
    <SafeAreaProvider initialMetrics={START}>
      <SafeAreaView edges={['left', 'right']} style={style}>{children}</SafeAreaView>
    </SafeAreaProvider>
  );
}

const START = { frame: { x: 0, y: 0, width: 0, height: 0 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

/** 안드로이드에서는 창이 화면 전체를 덮으므로 시계·홈 버튼 줄을 비켜 줌. 웹 창은 이미 비켜 있음.
 *  아이폰 시트는 위아래는 비켜 있고 옆만 봄 */
function Frame({ children }: { children: ReactNode }) {
  if (WEB) return <>{children}</>;
  if (Platform.OS === 'ios') return <SideSafe style={{ flex: 1, backgroundColor: colors.paper }}>{children}</SideSafe>;
  // 창(Modal)은 앱과 따로 떠 있어서 높이를 다시 재야 함
  return (
    <SafeAreaProvider>
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.paper }}>{children}</SafeAreaView>
    </SafeAreaProvider>
  );
}

export function Sheet({ visible, onClose, title, children, overlay, page, onBack }: {
  visible: boolean; onClose: () => void; title: string; children: ReactNode; overlay?: ReactNode;
  page?: string; // 창 안의 쪽 이름. 바뀌면 맨 위부터 보여 줌
  onBack?: () => void; // 안드로이드 뒤로 가기·Esc (없으면 창 닫기)
}) {
  const { t } = useI18n();
  return (
    <Modal visible={visible} animationType={WEB ? 'fade' : 'slide'} presentationStyle={WEB ? undefined : 'pageSheet'} onRequestClose={onBack ?? onClose}
      transparent={WEB}>
      <Frame>
      <KeyboardAvoidingView style={s.backdrop} behavior={WEB ? undefined : 'padding'}>
        <View style={s.sheet}>
          <LockScrollView key={page} keyboardShouldPersistTaps="handled" style={WEB ? { flexGrow: 0 } : undefined} contentContainerStyle={{ padding: 18, paddingBottom: 40 }}>
            <View style={s.head}>
              <CText bold style={s.h1} accessibilityRole="header">{title}</CText>
              <CButton label={t('닫기')} small onPress={onClose} color={colors.card} />
            </View>
            {children}
          </LockScrollView>
        </View>
        {overlay}
      </KeyboardAvoidingView>
      </Frame>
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
