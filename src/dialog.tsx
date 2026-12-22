// 알림창: 휴대폰은 시스템 알림창(Alert), 웹은 앱 안에 직접 그린 창.
// (react-native의 Alert는 웹에서 아무것도 안 보여줘서 따로 만듦)
// 사용법은 Alert.alert와 같음: showDialog(제목, 내용, 버튼들)
import { useCallback, useState } from 'react';
import { Alert, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useI18n } from './i18n/I18nProvider';

export type DialogButton = { text: string; style?: 'default' | 'cancel' | 'destructive'; onPress?: () => void };
type DialogState = { title: string; message?: string; buttons: DialogButton[] };

export function useDialog() {
  const [dialog, setDialog] = useState<DialogState | null>(null);
  const { t } = useI18n();
  const okText = t('확인');

  const showDialog = useCallback((title: string, message?: string, buttons?: DialogButton[]) => {
    const btns = buttons && buttons.length > 0 ? buttons : [{ text: okText }];
    if (Platform.OS !== 'web') return Alert.alert(title, message, btns);
    setDialog({ title, message, buttons: btns });
  }, [okText]);

  const press = (b?: DialogButton) => {
    setDialog(null);
    b?.onPress?.();
  };
  // Esc 키나 바깥 누르기 = '취소' 버튼 (없으면 그냥 닫기)
  const cancel = () => press(dialog?.buttons.find((b) => b.style === 'cancel'));

  const dialogView = (
    <Modal visible={dialog !== null} transparent animationType="fade" onRequestClose={cancel}>
      <Pressable style={s.backdrop} onPress={cancel} accessibilityLabel={t('닫기')}>
        <Pressable style={s.box} onPress={() => {}} accessibilityRole="alert">
          <Text style={s.title}>{dialog?.title}</Text>
          {!!dialog?.message && <Text style={s.message}>{dialog.message}</Text>}
          <View style={s.row}>
            {dialog?.buttons.map((b) => (
              <Pressable key={b.text} onPress={() => press(b)} accessibilityRole="button"
                style={[s.btn, b.style === 'cancel' ? s.btnCancel : b.style === 'destructive' ? s.btnDanger : s.btnMain]}>
                <Text style={b.style === 'cancel' ? s.textCancel : s.textMain}>{b.text}</Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );

  return { showDialog, dialogView };
}

const s = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  box: { backgroundColor: '#fff', borderRadius: 14, padding: 20, width: '100%', maxWidth: 360 },
  title: { fontSize: 17, fontWeight: '700', marginBottom: 6 },
  message: { fontSize: 14, color: '#555', marginBottom: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 16 }, // 버튼 3개가 좁은 화면을 넘치지 않게
  btn: { paddingHorizontal: 16, paddingVertical: 10, borderRadius: 8, minHeight: 40, justifyContent: 'center' },
  btnMain: { backgroundColor: '#4f46e5' },
  btnDanger: { backgroundColor: '#dc2626' },
  btnCancel: { backgroundColor: '#eee' },
  textMain: { color: '#fff', fontWeight: '700' },
  textCancel: { color: '#333', fontWeight: '600' },
});
