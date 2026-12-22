// 👤 내 계정 창: 이메일 → 6자리 인증번호 → 프로필(닉네임·주 악기) → 내 정보/로그아웃/탈퇴
// 로그인은 "공유할 때만" 필요해서, 목표·튜너·메트로놈은 로그인 없이도 다 쓸 수 있음.
// 1.1 나눔이 켜져 있으면 나눔 준비 단계(SharingGate)를 거치고, 어느 단계에서도 로그아웃·탈퇴 버튼이 보임.
// 로그인·프로필·계정 부품은 SharingGate.tsx 에 있고 여기서 다시 내보냄 (두 파일이 서로 부르지 않게).
import { useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { useDialog } from '../dialog';
import { SHARING_ENABLED } from '../features';
import { useShare } from '../sharing/ShareProvider';
import { CButton, CrayonBox, CText } from './crayon';
import { colors } from '../theme';
import { Sheet } from './Sheet';
import { AccountActions, LoginSteps, NotConfigured, ProfileForm, SharingGate, type Notify } from './SharingGate';
import { useI18n } from '../i18n/I18nProvider';

export { AccountActions, LoginSteps, NotConfigured, ProfileForm, type Notify };

export function AccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const auth = useAuth();
  const { showDialog, dialogView } = useDialog();
  const [editing, setEditing] = useState(false);
  const { t } = useI18n();

  const loggedIn = !!auth.email;
  // 로그인하고 (나눔이 켜져 있으면 나눔 준비도 끝난) 다음에 보이는 내 정보 부분
  let info;
  if (!auth.ready || (loggedIn && auth.profileLoading)) info = <ActivityIndicator color={colors.ink} style={{ margin: 30 }} />;
  else if (auth.profileError) info = (
    <View>
      <CText style={s.p}>{t('프로필을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')}</CText>
      <CButton label={`🔄 ${t('다시 불러오기')}`} onPress={auth.reloadProfile} color={colors.sky} />
    </View>
  );
  else if (!auth.profile || editing) info = <ProfileForm notify={showDialog} onDone={() => setEditing(false)} onCancel={auth.profile ? () => setEditing(false) : undefined} />;
  else info = <MyInfo notify={showDialog} onEdit={() => setEditing(true)} />;

  let body;
  if (SHARING_ENABLED) {
    body = (
      <SharingGate notify={showDialog} footer={<AccountActions notify={showDialog} />} onLater={onClose}>
        {info}
      </SharingGate>
    );
  } else if (!auth.configured) body = <NotConfigured />;
  else if (auth.ready && !loggedIn) body = <LoginSteps notify={showDialog} />;
  else body = info;

  return (
    <Sheet visible={visible} onClose={onClose} title={`👤 ${t('내 계정')}`} overlay={dialogView}>
      <CText style={s.note}>{t('로그인 없이도 목표·튜너·메트로놈은 다 쓸 수 있어요.\n녹음을 다른 사람과 나눌 때만 로그인이 필요해요.')}</CText>
      <CrayonBox color={colors.card} shadow={colors.sky}>{body}</CrayonBox>
    </Sheet>
  );
}

function MyInfo({ notify, onEdit }: { notify: Notify; onEdit: () => void }) {
  const auth = useAuth();
  const share = useShare();
  const { t, tx } = useI18n();
  // 만 14세 미만이면 누가 동의했는지(가린 이메일) 보여 줌
  const guardian = SHARING_ENABLED && share.status?.minor ? share.status.guardianEmailMasked : null;

  return (
    <View>
      <CText bold style={s.h2}>🎸 {auth.profile?.nickname}</CText>
      <CText style={s.p}>{t('주 악기')}: {tx(auth.profile?.instrument ?? '')}{'\n'}{t('이메일')}: {auth.email}</CText>
      {!!guardian && <CText style={s.p}>{t('보호자 동의: {email}', { email: guardian })}</CText>}
      <View style={[s.row, { marginBottom: 10 }]}>
        <CButton small label={`✏️ ${t('프로필 고치기')}`} onPress={onEdit} color={colors.yellow} />
      </View>
      <AccountActions notify={notify} />
    </View>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 6 },
  p: { fontSize: 18, lineHeight: 23, color: colors.inkSoft, marginBottom: 10 },
  note: { fontSize: 16, lineHeight: 20, color: colors.inkSoft, marginBottom: 14 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
});
