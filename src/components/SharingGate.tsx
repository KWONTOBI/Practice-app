// 1.1 나눔 준비 단계 화면 (함께 탭·나눔 시트·내 계정 창이 같이 씀). 준비가 끝나면(ready) children 을 그대로 보여 줌.
// 단계: 나이 → (만 14세 미만이면) 보호자 동의 → 로그인 → 나눔 약속 → 닉네임·주 악기 → 끝
// 보호자 단계에서도 [이미 가입했어요 → 로그인]으로 이미 있는 계정에만 로그인할 수 있음 (새 계정은 안 만듦)
// 창 위에 창을 띄우지 않고 그 자리에서 바뀜 (아이폰에서 창이 겹치면 안 열릴 때가 있음). 스크롤은 부르는 쪽이 맡음.
// 로그인·프로필·로그아웃/탈퇴 부품도 여기 있음 (AccountSheet 가 그대로 다시 내보냄 — 두 파일이 서로 부르지 않게).
// 약속 문서: supabase/SHARING.md §C.4, §C.5 "나눔 준비"
import { ReactNode, useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import {
  authErrorMessage, cleanCode, cleanEmail, INSTRUMENT_MAX, NICKNAME_MAX, pickInstrument, resendLeft, splitInstrument, validateNickname,
} from '../auth/profile';
import type { useDialog } from '../dialog';
import { SHARING_ENABLED } from '../features';
import { INSTRUMENTS, OTHER_INSTRUMENT } from '../goals';
import { useI18n } from '../i18n/I18nProvider';
import { LEGAL_URLS } from '../onboarding';
import { dayKey } from '../practice';
import { isNoAccountError, sharingErrorMessage } from '../sharing/errors';
import { birthYmFromMinorUntil, CONTACT_EMAIL, minorUntil } from '../sharing/rules';
import { useShare } from '../sharing/ShareProvider';
import { colors } from '../theme';
import { CButton, CInput, Chips, CText, Label } from './crayon';
import { BirthFields, checkBirth, GuardianPanel, isMinorYm } from './GuardianPanel';

export type Notify = ReturnType<typeof useDialog>['showDialog'];

/**
 * 나눔 준비가 끝났으면 children, 아니면 지금 단계 화면.
 * - footer: 로그인했는데 아직 준비 중일 때 아래에 그림 (내 계정 창은 로그아웃·탈퇴 버튼 → 어느 단계에서도 나갈 수 있게)
 * - compact: 제목·글씨를 조금 작게 (이미 제목이 있는 시트 안에서)
 * - onLater: 보호자 단계의 [나중에 할게요] (창을 닫는 곳에서만 줌. 없으면 그 버튼을 안 보여 줌)
 */
export function SharingGate({ notify, children, compact, footer, onLater }: {
  notify: Notify; children: ReactNode; compact?: boolean; footer?: ReactNode; onLater?: () => void;
}) {
  const share = useShare();
  const auth = useAuth();
  const { t } = useI18n();
  // 나이 단계에서 적은 태어난 해·달: 보호자 화면에 보여 주려고 이 화면에만 들고 있음 (저장 안 함)
  const [birthYm, setBirthYm] = useState<string | null>(null);
  const [guardianOpen, setGuardianOpen] = useState(false);
  // 보호자 단계의 [이미 가입했어요 → 로그인]을 눌렀나
  const [memberLogin, setMemberLogin] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!SHARING_ENABLED) return null;
  const gate = share.gate;
  if (gate === 'ready') return <>{children}</>;

  const h2 = [s.h2, compact && s.h2Compact];
  const p = [s.p, compact && s.pCompact];
  const signedIn = !!auth.userId;

  /** 버튼 하나 누르는 동안 잠그고, 실패하면 안내 */
  const run = async (job: () => Promise<void>) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      notify(t(sharingErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const contact = (
    <ContactLine text={t('나이를 잘못 골랐나요? 문의: {email}', { email: CONTACT_EMAIL })} />
  );

  // 보호자 화면에 보여 줄 태어난 해·달: 폰에 저장한 만 14세 미만 답에서 다시 계산 (창을 다시 열거나 앱을 다시 켜도 같음).
  // 저장된 답이 있으면 보호자 화면에서 고칠 수 없음 → 아이가 나이를 바꿔 동의를 건너뛰지 못하게
  const storedMinorUntil = share.localAge?.minorUntil ?? null;
  const lockedYm = (storedMinorUntil ? birthYmFromMinorUntil(storedMinorUntil) : null) ?? birthYm;

  let body: ReactNode;
  // 보호자 화면은 동의가 끝나 단계가 '로그인'으로 넘어가도 [자녀에게 돌려주기]를 누를 때까지 그대로 둠
  if (guardianOpen && (gate === 'guardian' || gate === 'login' || gate === 'register')) {
    body = (
      <GuardianPanel birthYm={lockedYm} notify={notify}
        onDone={(token) => { void share.setConsentToken(token); }}
        onCancel={() => setGuardianOpen(false)}
        onNotMinor={() => {
          // 보호자 인증번호 확인 뒤 서버가 '만 14세 이상'이라고 했을 때만 불림 → 그 답으로 저장
          void share.saveLocalAge({ minorUntil: null, savedAt: new Date().toISOString() });
          setGuardianOpen(false);
        }} />
    );
  } else if (gate === 'guardian' && memberLogin && !signedIn) {
    // 이미 가입한 아이(또는 같은 폰을 쓰는 가족)가 다시 로그인: 새 계정은 만들지 않음. 로그인 뒤 다음 단계는 게이트가 정함
    body = <LoginSteps notify={notify} member onBack={() => setMemberLogin(false)} />;
  } else if (gate === 'server_off') {
    body = <NotConfigured />;
  } else if (gate === 'loading') {
    body = (
      <View style={s.center}>
        <ActivityIndicator color={colors.ink} />
        <CText style={p}>{t('준비 중…')}</CText>
      </View>
    );
  } else if (gate === 'update_app') {
    // 서버의 약관·보호자 동의 버전이 이 앱보다 새것 → 이 앱으로는 동의할 수 없음 (로그아웃·탈퇴는 아래에서 그대로)
    body = (
      <View>
        <CText bold style={h2} accessibilityRole="header">📲 {t('앱을 최신 버전으로 업데이트해 주세요')}</CText>
        <CText style={p}>{t('응원 약속이 바뀌어서 이 버전의 앱으로는 응원 기능을 쓸 수 없어요. 목표·녹음·튜너 같은 연습 기능은 그대로 쓸 수 있어요.')}</CText>
        <ContactLine text={t('문의: {email}', { email: CONTACT_EMAIL })} />
      </View>
    );
  } else if (gate === 'error') {
    body = (
      <View>
        <CText bold style={h2}>📡 {t('응원 정보를 불러오지 못했어요')}</CText>
        <CButton label={busy ? t('준비 중…') : `🔄 ${t('다시 시도')}`} onPress={() => run(share.refresh)} disabled={busy} color={colors.sky} />
      </View>
    );
  } else if (gate === 'age') {
    body = <AgeStep notify={notify} compact={compact} onBirthYm={setBirthYm} footerLine={contact} />;
  } else if (gate === 'guardian') {
    body = (
      <View>
        <CText bold style={h2} accessibilityRole="header">{t('👨‍👩‍👧 보호자 동의가 먼저 필요해요')}</CText>
        <CText style={p}>{t('만 14세 미만은 응원 기능을 쓰려면 부모님 등 보호자의 동의가 필요해요. 보호자에게 폰을 건네주세요.')}</CText>
        <View style={s.row}>
          <CButton label={t('보호자가 왔어요')} onPress={() => setGuardianOpen(true)} color={colors.green} />
          {onLater && <CButton label={t('나중에 할게요')} onPress={onLater} color={colors.card} />}
        </View>
        <CText style={[p, s.gap]}>{t('동의하지 않아도 목표·녹음·튜너·메트로놈·플레이어는 그대로 쓸 수 있어요.')}</CText>
        {/* 이미 가입한 아이가 로그아웃했거나 기기를 바꿨을 때: 보호자 동의를 다시 하지 않고 로그인 (탈퇴도 할 수 있게) */}
        {!signedIn && (
          <CButton small label={t('이미 가입했어요 → 로그인')} onPress={() => setMemberLogin(true)} color={colors.card}
            style={[s.gap, { alignSelf: 'flex-start' }]} />
        )}
        {contact}
      </View>
    );
  } else if (gate === 'login') {
    // 보호자 동의 토큰이 있으면 = 아이가 로그인할 차례
    body = (
      <View>
        {share.consentToken !== null && <CText bold style={p}>{t('이제 내 이메일로 로그인해요. 보호자 이메일과 달라야 해요.')}</CText>}
        <LoginSteps notify={notify} />
      </View>
    );
  } else if (gate === 'register' || gate === 'terms') {
    const again = gate === 'terms';
    body = (
      <View>
        <CText bold style={h2} accessibilityRole="header">{t('🤝 응원 약속')}</CText>
        {again && <CText bold style={p}>{t('이용약관이 바뀌었어요. 다시 읽고 약속해 주세요.')}</CText>}
        <CText style={s.item}>• {t('다른 사람을 아프게 하는 말·녹음은 올리지 않아요.')}</CText>
        <CText style={s.item}>• {t('남의 녹음·원곡 음원을 내 것처럼 올리지 않아요.')}</CText>
        <CText style={s.item}>• {t('이름·학교·전화번호 같은 개인정보는 올리지 않아요.')}</CText>
        <CText style={s.item}>• {t('신고가 많은 글은 숨겨지고, 규칙을 어기면 응원 기능이 막힐 수 있어요.')}</CText>
        <View style={s.row}>
          <CButton small label={t('이용약관')} onPress={() => { Linking.openURL(LEGAL_URLS.terms).catch(() => {}); }} color={colors.card} />
          <CButton small label={t('개인정보처리방침')} onPress={() => { Linking.openURL(LEGAL_URLS.privacy).catch(() => {}); }} color={colors.card} />
        </View>
        {/* 버튼을 누르면 무엇에 동의하는지 바로 위에 적음 (약관 동의 기록이 남으니까) */}
        <CText style={[s.item, s.gap]}>{t('[약속할게요]를 누르면 이용약관(불쾌한 콘텐츠·괴롭힘 무관용)과 개인정보처리방침에 동의하는 거예요.')}</CText>
        <CButton label={busy ? t('준비 중…') : t('약속할게요')} onPress={() => run(again ? share.acceptTerms : share.register)} disabled={busy}
          color={colors.green} style={s.gapSmall} />
        {/* 아래에 계정 버튼이 없는 화면(함께 탭·나누기 시트): 보호자 이메일 등 잘못된 이메일로 들어왔으면 나갈 수 있게 */}
        {!footer && (
          <View style={s.footer}>
            <CText style={s.who}>{t('이메일')}: {auth.email}</CText>
            <CButton small label={t('로그아웃')} onPress={() => run(auth.signOut)} disabled={busy} color={colors.card}
              style={{ alignSelf: 'flex-start' }} />
          </View>
        )}
      </View>
    );
  } else if (gate === 'profile') {
    body = (
      <View>
        <CText bold style={p}>{t('서로 응원할 때 쓸 닉네임과 주 악기를 정해 주세요')}</CText>
        {/* 저장하면 서버의 "프로필 있음"이 바뀌니 상태를 새로 받음 */}
        <ProfileForm notify={notify} onDone={() => { void share.refresh(); }} />
      </View>
    );
  } else if (gate === 'suspended') {
    const until = share.status?.suspendedUntil ?? null;
    // 서버는 마이크로초까지 줌 → 밀리초까지만 읽음. 'infinity'(영구)처럼 날짜가 아니면 날짜 없이 안내
    const end = until ? Date.parse(until.replace(/(\.\d{3})\d+/, '$1')) : NaN;
    body = (
      <View>
        <CText bold style={p}>
          🚫 {Number.isFinite(end)
            ? t('규칙 위반으로 {date}까지 응원 기능이 막혔어요.', { date: dayKey(new Date(end)) })
            : t('규칙 위반으로 응원 기능이 잠시 막혔어요. 문의 메일로 알려 주세요')}
        </CText>
        <ContactLine text={t('문의: {email}', { email: CONTACT_EMAIL })} />
      </View>
    );
  } else {
    // consent_withdrawn
    body = (
      <View>
        <CText style={p}>{t('보호자 동의가 철회되어 응원 기능을 쓸 수 없어요')}</CText>
        <ContactLine text={t('문의: {email}', { email: CONTACT_EMAIL })} />
      </View>
    );
  }

  return (
    <View>
      {body}
      {signedIn && footer && (
        <View style={s.footer}>
          <CText style={s.who}>{t('이메일')}: {auth.email}</CText>
          {footer}
        </View>
      )}
    </View>
  );
}

/** 나이 묻기: 태어난 해·달 (기본값 없음). 폰에는 "제한이 풀리는 날"만 저장 */
function AgeStep({ notify, compact, onBirthYm, footerLine }: {
  notify: Notify; compact?: boolean; onBirthYm: (ym: string) => void; footerLine: ReactNode;
}) {
  const share = useShare();
  const { t } = useI18n();
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');

  const next = () => {
    const today = dayKey(new Date());
    const r = checkBirth(year, month, today);
    if ('problem' in r) return notify(t(r.problem));
    const minor = isMinorYm(r.ym, today);
    onBirthYm(r.ym);
    void share.saveLocalAge({ minorUntil: minor ? minorUntil(r.ym) : null, savedAt: new Date().toISOString() });
  };

  return (
    <View>
      <CText bold style={[s.h2, compact && s.h2Compact]} accessibilityRole="header">{t('🎂 태어난 해와 달을 알려 주세요')}</CText>
      <CText style={[s.p, compact && s.pCompact]}>
        {t('만 14세 미만이면 보호자 동의가 먼저 필요해서 물어봐요. 서버에는 만 14세 미만일 때만 제한이 풀리는 날(태어난 달로 계산)을 저장해요.')}
      </CText>
      <BirthFields year={year} month={month} onYear={setYear} onMonth={setMonth} />
      <CButton label={t('다음')} onPress={next} color={colors.green} />
      {footerLine}
    </View>
  );
}

/** 문의 메일 줄 (누르면 메일 앱) */
function ContactLine({ text }: { text: string }) {
  return (
    <Pressable onPress={() => { Linking.openURL(`mailto:${CONTACT_EMAIL}`).catch(() => {}); }} accessibilityRole="link" accessibilityLabel={text}
      style={s.contact}>
      <CText style={s.contactText}>{text}</CText>
    </Pressable>
  );
}

// ── 로그인·프로필·계정 부품 (AccountSheet 에서도 다시 내보냄) ──────────────────

export function NotConfigured() {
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

/**
 * 이메일 → 숫자 6자리로 로그인.
 * - member: 이미 가입한 계정만 (새 계정을 만들지 않음. 보호자 단계에서 씀). 없는 이메일이면 안내
 * - onBack: [취소]를 보여 주고 누르면 부름
 */
export function LoginSteps({ notify, member, onBack }: { notify: Notify; member?: boolean; onBack?: () => void }) {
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
      await auth.sendCode(target, member ? { createUser: false } : undefined);
      setSentTo(target);
      setSentAt(Date.now());
      setNow(Date.now());
      setCode('');
    } catch (e) {
      if (member && isNoAccountError(e)) notify(t('이 이메일로 가입한 계정이 없어요'));
      else notify(t('인증번호를 보내지 못했어요'), t(authErrorMessage(e)));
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

  const back = onBack && (
    <CButton small label={t('취소')} onPress={onBack} disabled={busy} color={colors.card} style={[s.gap, { alignSelf: 'flex-start' }]} />
  );

  if (!sentTo) {
    return (
      <View>
        <CText bold style={s.h2}>📧 {t('이메일로 로그인')}</CText>
        <CText style={s.p}>
          {member
            ? t('이미 가입한 이메일로만 들어갈 수 있어요. 메일로 오는 숫자 6자리를 적어 주세요.')
            : t('비밀번호 없이, 메일로 오는 숫자 6자리로 들어가요. 처음이면 자동으로 가입돼요.')}
        </CText>
        <CInput placeholder={t('이메일 주소')} value={email} onChangeText={setEmail} accessibilityLabel={t('이메일 주소')}
          keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress"
          inputMode="email" returnKeyType="send" onSubmitEditing={() => send(cleanEmail(email))} editable={!busy} />
        <CButton label={busy ? t('보내는 중…') : t('인증번호 받기')} onPress={() => send(cleanEmail(email))} disabled={busy} />
        {back}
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
      {back}
    </View>
  );
}

export function ProfileForm({ notify, onDone, onCancel }: { notify: Notify; onDone: () => void; onCancel?: () => void }) {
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
      // 1.1 나눔: 금칙어 닉네임 같은 서버 에러 코드도 알아들음 (그 밖은 예전과 같은 로그인 오류 안내)
      notify(t('저장하지 못했어요'), t(sharingErrorMessage(e)));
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

/** 로그아웃 + 회원 탈퇴(확인 후). 나눔 준비 중 어느 단계에서도 보이게 게이트 아래에 붙임 */
export function AccountActions({ notify }: { notify: Notify }) {
  const auth = useAuth();
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);

  const run = async (job: () => Promise<void>, failTitle: string) => {
    setBusy(true);
    try {
      await job();
    } catch (e) {
      notify(failTitle, t(sharingErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = () => notify(t('정말 탈퇴할까요?'),
    t('닉네임·프로필과 올린 녹음·좋아요·친구·팀이 서버에서 지워지고 되돌릴 수 없어요.\n신고받은 적이 있으면 그 기록은 닉네임·글 제목과 함께 1년 남아요 (만 14세 미만은 닉네임도 지워요).\n이 폰에 저장된 목표·녹음은 그대로 남아요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('탈퇴하기'), style: 'destructive', onPress: () => run(auth.deleteAccount, t('탈퇴하지 못했어요')) },
    ]);

  return (
    <View>
      <CButton small label={t('로그아웃')} onPress={() => run(auth.signOut, t('로그아웃하지 못했어요'))} disabled={busy} color={colors.card}
        style={{ alignSelf: 'flex-start' }} />
      <CButton small label={t('회원 탈퇴')} onPress={confirmDelete} disabled={busy} color={colors.card} textColor={colors.red}
        style={{ marginTop: 18, alignSelf: 'flex-start' }} />
    </View>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 6 },
  h2Compact: { fontSize: 20 },
  p: { fontSize: 18, lineHeight: 23, color: colors.inkSoft, marginBottom: 10 },
  pCompact: { fontSize: 16, lineHeight: 21 },
  item: { fontSize: 17, lineHeight: 22, color: colors.ink, marginBottom: 6 },
  code: { fontSize: 28, letterSpacing: 6, textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  gap: { marginTop: 14 },
  gapSmall: { marginTop: 8 },
  center: { alignItems: 'center', gap: 8, paddingVertical: 24 },
  contact: { minHeight: 44, justifyContent: 'center', marginTop: 8 },
  contactText: { fontSize: 16, color: colors.blue, textDecorationLine: 'underline' },
  footer: { marginTop: 22, paddingTop: 12, borderTopWidth: 2, borderColor: colors.hint, borderStyle: 'dashed' },
  who: { fontSize: 16, color: colors.inkSoft, marginBottom: 8 },
});
