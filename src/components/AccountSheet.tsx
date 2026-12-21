// 👤 내 계정 창: 이메일 → 6자리 인증번호 → 프로필(닉네임·주 악기) → 내 정보/로그아웃/탈퇴
// 로그인은 "공유할 때만" 필요해서, 목표·튜너·메트로놈은 로그인 없이도 다 쓸 수 있음.
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import {
  authErrorMessage, cleanCode, cleanEmail, INSTRUMENT_MAX, NICKNAME_MAX, pickInstrument, resendLeft, splitInstrument, validateNickname,
} from '../auth/profile';
import { INSTRUMENTS, OTHER_INSTRUMENT } from '../goals';
import { useDialog } from '../dialog';
import { CButton, CInput, Chips, CrayonBox, CText, Label } from './crayon';
import { colors } from '../theme';
import { Sheet } from './Sheet';
import { useI18n } from '../i18n/I18nProvider';

export function AccountSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const auth = useAuth();
  const { showDialog, dialogView } = useDialog();
  const [editing, setEditing] = useState(false);
  const { t } = useI18n();

  const loggedIn = !!auth.email;
  let body;
  if (!auth.configured) body = <NotConfigured />;
  else if (!auth.ready || (loggedIn && auth.profileLoading)) body = <ActivityIndicator color={colors.ink} style={{ margin: 30 }} />;
  else if (!loggedIn) body = <LoginSteps notify={showDialog} />;
  else if (auth.profileError) body = (
    <View>
      <CText style={s.p}>{t('프로필을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.')}</CText>
      <CButton label={`🔄 ${t('다시 불러오기')}`} onPress={auth.reloadProfile} color={colors.sky} />
    </View>
  );
  else if (!auth.profile || editing) body = <ProfileForm notify={showDialog} onDone={() => setEditing(false)} onCancel={auth.profile ? () => setEditing(false) : undefined} />;
  else body = <MyInfo notify={showDialog} onEdit={() => setEditing(true)} />;

  return (
    <Sheet visible={visible} onClose={onClose} title={`👤 ${t('내 계정')}`} overlay={dialogView}>
      <CText style={s.note}>{t('로그인 없이도 목표·튜너·메트로놈은 다 쓸 수 있어요.\n녹음을 다른 사람과 나눌 때만 로그인이 필요해요.')}</CText>
      <CrayonBox color={colors.card} shadow={colors.sky}>{body}</CrayonBox>
    </Sheet>
  );
}

type Notify = ReturnType<typeof useDialog>['showDialog'];

function NotConfigured() {
  const { t } = useI18n();
  return (
    <View>
      <CText bold style={s.h2}>🔌 {t('아직 서버가 연결되지 않았어요')}</CText>
      <CText style={s.p}>
        {t('Supabase 프로젝트를 만들고, 컴퓨터의 Practice-app 폴더에 .env 파일(서버 주소·공개 키)을 넣은 뒤 앱을 다시 켜면 로그인할 수 있어요.')}
      </CText>
    </View>
  );
}

function LoginSteps({ notify }: { notify: Notify }) {
  const auth = useAuth();
  const { t } = useI18n();
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  // 다시 받기 남은 시간 표시용 1초 시계
  useEffect(() => {
    if (sentAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sentAt]);
  const wait = resendLeft(sentAt, now);

  const send = async (target: string | null) => {
    if (!target) return notify(t('이메일 주소를 다시 확인해 주세요'), t('예: practice@example.com'));
    setBusy(true);
    try {
      await auth.sendCode(target);
      setSentTo(target);
      setSentAt(Date.now());
      setNow(Date.now());
      setCode('');
    } catch (e) {
      notify(t('인증번호를 보내지 못했어요'), t(authErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const verify = async () => {
    const c = cleanCode(code);
    if (!sentTo || !c) return notify(t('메일로 받은 숫자 6자리를 적어 주세요'));
    setBusy(true);
    try {
      await auth.verifyCode(sentTo, c); // 성공하면 로그인 상태가 바뀌어 다음 화면으로 넘어감
    } catch (e) {
      notify(t('로그인하지 못했어요'), t(authErrorMessage(e)));
      setBusy(false);
    }
  };

  if (!sentTo) {
    return (
      <View>
        <CText bold style={s.h2}>📧 {t('이메일로 로그인')}</CText>
        <CText style={s.p}>{t('비밀번호 없이, 메일로 오는 숫자 6자리로 들어가요. 처음이면 자동으로 가입돼요.')}</CText>
        <CInput placeholder={t('이메일 주소')} value={email} onChangeText={setEmail} accessibilityLabel={t('이메일 주소')}
          keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress"
          inputMode="email" returnKeyType="send" onSubmitEditing={() => send(cleanEmail(email))} editable={!busy} />
        <CButton label={busy ? t('보내는 중…') : t('인증번호 받기')} onPress={() => send(cleanEmail(email))} disabled={busy} />
      </View>
    );
  }

  return (
    <View>
      <CText bold style={s.h2}>🔢 {t('인증번호 입력')}</CText>
      <CText style={s.p}>{t('{email} 로 보낸 숫자 6자리를 적어 주세요. 메일이 안 보이면 스팸함도 확인해 봐요.', { email: sentTo })}</CText>
      <CInput placeholder="123456" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} accessibilityLabel={t('인증번호')}
        keyboardType="number-pad" inputMode="numeric" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={10}
        style={s.code} returnKeyType="done" onSubmitEditing={verify} editable={!busy} />
      <CButton label={busy ? t('확인 중…') : t('확인')} onPress={verify} disabled={busy} color={colors.green} />
      <View style={s.row}>
        <CButton small label={wait > 0 ? t('다시 받기 ({n}초)', { n: wait }) : t('다시 받기')} onPress={() => send(sentTo)} disabled={busy || wait > 0}
          color={colors.card} />
        <CButton small label={t('이메일 바꾸기')} onPress={() => { setSentTo(null); setSentAt(null); setCode(''); }} disabled={busy}
          color={colors.card} />
      </View>
    </View>
  );
}

function ProfileForm({ notify, onDone, onCancel }: { notify: Notify; onDone: () => void; onCancel?: () => void }) {
  const auth = useAuth();
  const { t, tx } = useI18n();
  const start = auth.profile ? splitInstrument(auth.profile.instrument) : { choice: INSTRUMENTS[0] as string, custom: '' };
  const [nickname, setNickname] = useState(auth.profile?.nickname ?? '');
  const [choice, setChoice] = useState(start.choice);
  const [custom, setCustom] = useState(start.custom);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const problem = validateNickname(nickname, t);
    if (problem) return notify(problem);
    const instrument = pickInstrument(choice, custom);
    if (!instrument) return notify(t('악기 이름을 적어 주세요'));
    setBusy(true);
    try {
      await auth.saveProfile({ nickname: nickname.trim(), instrument });
      setBusy(false);
      onDone();
    } catch (e) {
      setBusy(false);
      notify(t('저장하지 못했어요'), t(authErrorMessage(e)));
    }
  };

  return (
    <View>
      <CText bold style={s.h2}>{onCancel ? `✏️ ${t('프로필 고치기')}` : `🎉 ${t('반가워요! 프로필을 만들어요')}`}</CText>
      <Label>{t('닉네임 (한글·영문·숫자·_ 2~{n}자)', { n: NICKNAME_MAX })}</Label>
      <CInput placeholder={t('예: 토비_기타')} value={nickname} onChangeText={setNickname} accessibilityLabel={t('닉네임')}
        autoCapitalize="none" autoCorrect={false} maxLength={NICKNAME_MAX + 4} editable={!busy} />
      <Label>{t('주 악기')}</Label>
      <Chips items={INSTRUMENTS} value={choice} onChange={setChoice} label={t('주 악기')} show={tx} />
      {choice === OTHER_INSTRUMENT && (
        <CInput placeholder={t('악기 이름 (예: 우쿨렐레)')} value={custom} onChangeText={setCustom} accessibilityLabel={t('악기 이름')}
          maxLength={INSTRUMENT_MAX} editable={!busy} />
      )}
      <View style={s.row}>
        <CButton label={busy ? t('저장 중…') : t('저장')} onPress={save} disabled={busy} color={colors.green} />
        {onCancel && <CButton label={t('취소')} onPress={onCancel} disabled={busy} color={colors.card} />}
      </View>
    </View>
  );
}

function MyInfo({ notify, onEdit }: { notify: Notify; onEdit: () => void }) {
  const auth = useAuth();
  const { t, tx } = useI18n();
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<void>, failTitle: string) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      notify(failTitle, t(authErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => notify(t('정말 탈퇴할까요?'), t('닉네임·프로필이 서버에서 지워지고 되돌릴 수 없어요.\n이 폰에 저장된 목표·녹음은 그대로 남아요.'), [
    { text: t('취소'), style: 'cancel' },
    { text: t('탈퇴하기'), style: 'destructive', onPress: () => run(auth.deleteAccount, t('탈퇴하지 못했어요')) },
  ]);

  return (
    <View>
      <CText bold style={s.h2}>🎸 {auth.profile?.nickname}</CText>
      <CText style={s.p}>{t('주 악기')}: {tx(auth.profile?.instrument ?? '')}{'\n'}{t('이메일')}: {auth.email}</CText>
      <View style={s.row}>
        <CButton small label={`✏️ ${t('프로필 고치기')}`} onPress={onEdit} disabled={busy} color={colors.yellow} />
        <CButton small label={t('로그아웃')} onPress={() => run(auth.signOut, t('로그아웃하지 못했어요'))} disabled={busy} color={colors.card} />
      </View>
      <CButton small label={t('회원 탈퇴')} onPress={confirmDelete} disabled={busy} color={colors.card} textColor={colors.red}
        style={{ marginTop: 18, alignSelf: 'flex-start' }} />
    </View>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 6 },
  p: { fontSize: 18, lineHeight: 23, color: colors.inkSoft, marginBottom: 10 },
  note: { fontSize: 16, lineHeight: 20, color: colors.inkSoft, marginBottom: 14 },
  code: { fontSize: 28, letterSpacing: 6, textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
});
