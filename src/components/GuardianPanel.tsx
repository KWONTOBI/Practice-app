// 1.1 나눔: 만 14세 미만 보호자 동의 화면. 아이가 폰을 보호자에게 건네면, 보호자가 같은 폰에서
// 보호자 이메일 인증번호로 확인하고 동의 → 서버가 30분짜리 1회용 토큰을 줌 → 아이가 로그인해서 가입할 때 씀.
// 보호자 로그인은 "두 번째 연결"(createGuardianClient, 메모리에만)이라 아이의 로그인과 섞이지 않음.
// 약속 문서: supabase/SHARING.md §2-1, §C.5 "나눔 준비" 3번
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { cleanCode, cleanEmail, resendLeft } from '../auth/profile';
import { createGuardianClient } from '../auth/supabase';
import { msg } from '../i18n/fill';
import type { Msg } from '../i18n/messages';
import { useI18n } from '../i18n/I18nProvider';
import { LEGAL_URLS } from '../onboarding';
import { dayKey } from '../practice';
import { serverErrorCode, sharingErrorMessage } from '../sharing/errors';
import { confirmGuardianConsent, sendGuardianCode } from '../sharing/guardian';
import { cleanBirthYm, CONTACT_EMAIL, isMinorOn, minorUntil } from '../sharing/rules';
import { colors } from '../theme';
import { CButton, CInput, Chips, CText, Label } from './crayon';
import type { Notify } from './SharingGate';

/** 보호자 안내 전문 (docs/guardian.html) */
const GUARDIAN_URL = `${LEGAL_URLS.support}guardian.html`;

const MONTHS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'];

/** 태어난 해·달 입력 검사 → 'YYYY-MM' 또는 안내 문구 (나이 단계와 보호자 화면이 같이 씀) */
export function checkBirth(year: string, month: string, today: string): { ym: string } | { problem: Msg } {
  const y = year.trim();
  if (!/^\d{4}$/.test(y)) return { problem: msg('태어난 해를 숫자 4자리로 적어 주세요') };
  const m = Number(month);
  if (!month || !Number.isInteger(m)) return { problem: msg('태어난 달을 골라 주세요') };
  const ym = cleanBirthYm(y, m, today);
  if (ym) return { ym };
  // 1900년보다 앞이면 잘못 적은 것, 아니면 아직 안 온 달
  return { problem: Number(y) < 1900 ? msg('입력한 내용을 다시 확인해 주세요') : msg('아직 오지 않은 날짜예요') };
}

/** 이 태어난 해·달이면 오늘 만 14세 미만인가 */
export const isMinorYm = (ym: string, today: string) => isMinorOn(minorUntil(ym), today);

/** 태어난 해(숫자 4자리) + 태어난 달(1~12 칩). 기본값 없음 */
export function BirthFields({ year, month, onYear, onMonth, disabled }: {
  year: string; month: string; onYear: (v: string) => void; onMonth: (v: string) => void; disabled?: boolean;
}) {
  const { t } = useI18n();
  return (
    <View>
      <CInput placeholder={t('태어난 해 (예: 2010)')} value={year} onChangeText={(v) => onYear(v.replace(/\D/g, '').slice(0, 4))}
        accessibilityLabel={t('태어난 해 (예: 2010)')} keyboardType="number-pad" inputMode="numeric" maxLength={4} editable={!disabled} />
      <Label>{t('태어난 달')}</Label>
      <Chips wrap items={MONTHS} value={month} onChange={(v) => { if (!disabled) onMonth(v); }} label={t('태어난 달')} />
    </View>
  );
}

/** 체크 칸 (글자를 눌러도 체크됨) */
function CheckRow({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <Pressable onPress={() => onChange(!checked)} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked, disabled: !!disabled }}
      accessibilityLabel={label} style={s.check}>
      <CText style={s.box}>{checked ? '☑️' : '⬜'}</CText>
      <CText bold={checked} style={s.checkText}>{label}</CText>
    </Pressable>
  );
}

/**
 * 보호자 화면.
 * - birthYm: 폰에 저장한 만 14세 미만 답의 'YYYY-MM' (부모가 저장된 답에서 다시 계산해 줌).
 *   값이 있으면 고칠 수 없게 보여 주기만 함 (아이가 나이를 다시 고르지 못하게. 잘못 골랐으면 문의 메일로).
 *   null 은 저장된 답이 없을 때뿐 → 그때만 보호자가 적음
 * - onDone(token): 동의가 끝나 토큰을 받은 순간 바로 부름 (부모가 30분 저장). 그 뒤 이 화면은 "끝났어요" 안내를 보여 줌
 * - onCancel: 보호자 화면 닫기 — [취소], 또는 끝난 뒤 [자녀에게 돌려주기]
 * - onNotMinor: 보호자 인증번호 확인 뒤 서버가 not_minor(만 14세 이상)라고 했을 때만 부름 (폰에서 먼저 판단하지 않음)
 */
export function GuardianPanel({ birthYm, onDone, onCancel, onNotMinor, notify }: {
  birthYm: string | null; onDone: (token: string) => void; onCancel: () => void; onNotMinor: () => void; notify: Notify;
}) {
  const { t } = useI18n();
  const [client] = useState(() => createGuardianClient());
  const [year, setYear] = useState('');
  const [month, setMonth] = useState('');
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [code, setCode] = useState('');
  const [agreeInfo, setAgreeInfo] = useState(false);
  const [agreeGuardian, setAgreeGuardian] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  // 다시 받기 남은 시간 표시용 1초 시계
  useEffect(() => {
    if (sentAt === null) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [sentAt]);
  const wait = resendLeft(sentAt, now);

  /** 자녀의 태어난 해·달 (아이가 적은 값, 없으면 보호자가 적은 값). 문제가 있으면 안내하고 null */
  const childYm = (): string | null => {
    if (birthYm) return birthYm;
    const r = checkBirth(year, month, dayKey(new Date()));
    if ('problem' in r) {
      notify(t(r.problem));
      return null;
    }
    return r.ym;
  };

  /** 서버가 확인한 나이가 만 14세 이상: 동의 없이 가입하면 됨 */
  const notMinor = () => {
    onNotMinor();
    notify(t('보호자가 알려 준 나이로는 만 14세 이상이에요. 보호자 동의 없이 가입할 수 있어요.'));
  };

  const send = async (target: string | null) => {
    if (!client) return notify(t('아직 서버가 연결되지 않았어요'));
    // 나이는 폰에서 먼저 판단하지 않음: 인증번호 확인 뒤 서버의 not_minor 만 따름 (아이가 나이를 바꿔 동의를 건너뛰지 못하게)
    if (!childYm()) return;
    if (!target) return notify(t('이메일 주소를 다시 확인해 주세요'), t('예: practice@example.com'));
    setBusy(true);
    try {
      await sendGuardianCode(client, target);
      setSentTo(target);
      setSentAt(Date.now());
      setNow(Date.now());
      setCode('');
    } catch (e) {
      notify(t('인증번호를 보내지 못했어요'), t(sharingErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };

  const agree = async () => {
    if (!client || !sentTo) return;
    const c = cleanCode(code);
    if (!c) return notify(t('보호자 이메일로 받은 숫자 6자리를 적어 주세요'));
    if (!agreeInfo || !agreeGuardian) return notify(t('두 가지 모두 체크해 주세요'));
    const ym = childYm();
    if (!ym) return;
    setBusy(true);
    try {
      const token = await confirmGuardianConsent(client, sentTo, c, ym);
      onDone(token);
      setDone(true);
      setBusy(false);
    } catch (e) {
      setBusy(false);
      const err = serverErrorCode(e);
      if (err === 'not_minor') return notMinor();
      notify(t(sharingErrorMessage(e)));
      // 서버가 미성년 가입을 멈춘 상태: 더 할 수 있는 게 없으니 닫음
      if (err === 'minors_closed') onCancel();
    }
  };

  if (done) {
    return (
      <View>
        <CText bold style={s.h2} accessibilityRole="header">{t('✅ 동의가 끝났어요. 이제 폰을 자녀에게 돌려주세요.')}</CText>
        <CText style={s.p}>{t('30분 안에 자녀의 이메일로 로그인해 주세요.')}</CText>
        <CButton label={t('자녀에게 돌려주기')} onPress={onCancel} color={colors.green} />
      </View>
    );
  }

  return (
    <View>
      <CText bold style={s.h2} accessibilityRole="header">👨‍👩‍👧 {t('보호자 동의')}</CText>
      <CText style={s.p}>{t('안녕하세요. 자녀가 Practice and peace의 응원(연습 녹음 공유) 기능을 쓰려고 해요. 아래 내용을 읽고 동의해 주세요.')}</CText>
      <View style={s.terms}>
        <CText bold style={s.item}>{t('모으는 정보')}</CText>
        <CText style={s.item}>• {t('자녀: 이메일, 닉네임·주 악기·프로필 이모지, 제한이 풀리는 날(태어난 달로 계산), 공유하려고 올린 녹음과 목표 내용, 좋아요·싫어요, 친구·팀, 신고·차단 기록')}</CText>
        <CText style={s.item}>• {t('보호자: 이메일 (동의 확인용. 가려진 형태와 해시값(되돌리기 어려운 값)으로만 보관)')}</CText>
        <CText style={s.item}>{t('목적: 연습 녹음 공유와 피드백, 안전한 운영(신고·차단)')}</CText>
        <CText style={s.item}>{t('보관 기간: 자녀가 탈퇴할 때까지. 동의를 철회하면 7일 안에 자녀 계정과 녹음을 지워요.')}</CText>
        <CText style={s.item}>{t('저장 위치: Supabase (미국 회사, 아시아 지역 서버)')}</CText>
        <CText style={s.item}>{t('동의하지 않을 권리: 동의하지 않아도 연습 기능은 모두 쓸 수 있고, 응원(공유) 기능만 못 써요.')}</CText>
        <CText style={s.item}>{t('만 14세 미만은 "모두" 공개를 쓸 수 없고 친구·팀에게만 공유할 수 있어요. 어른이 먼저 친구 요청을 보낼 수도 없어요.')}</CText>
        <CText style={s.item} selectable>{t('동의 철회·문의: {email}', { email: CONTACT_EMAIL })}</CText>
        <CButton small label={t('보호자 안내 전문 보기')} onPress={() => { Linking.openURL(GUARDIAN_URL).catch(() => {}); }} color={colors.card}
          style={{ alignSelf: 'flex-start', marginTop: 6 }} />
      </View>

      {birthYm ? (
        <View>
          <CText bold style={s.p}>{t('자녀가 알려 준 태어난 해·달: {ym}', { ym: birthYm })}</CText>
          {/* 앱에서는 나이를 다시 고를 수 없음 → 잘못 골랐으면 문의 메일로 */}
          <Pressable onPress={() => { Linking.openURL(`mailto:${CONTACT_EMAIL}`).catch(() => {}); }} accessibilityRole="link"
            accessibilityLabel={t('나이를 잘못 골랐나요? 문의: {email}', { email: CONTACT_EMAIL })} style={s.contact}>
            <CText style={s.contactText}>{t('나이를 잘못 골랐나요? 문의: {email}', { email: CONTACT_EMAIL })}</CText>
          </Pressable>
        </View>
      ) : (
        <View>
          <Label>{t('자녀의 태어난 해와 달을 적어 주세요')}</Label>
          <BirthFields year={year} month={month} onYear={setYear} onMonth={setMonth} disabled={busy} />
        </View>
      )}

      {!sentTo ? (
        <View>
          <Label>{t('보호자 이메일')}</Label>
          <CInput placeholder={t('보호자 이메일')} value={email} onChangeText={setEmail} accessibilityLabel={t('보호자 이메일')}
            keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress"
            inputMode="email" returnKeyType="send" onSubmitEditing={() => send(cleanEmail(email))} editable={!busy} />
          <CButton label={busy ? t('보내는 중…') : t('인증번호 받기')} onPress={() => send(cleanEmail(email))} disabled={busy} />
        </View>
      ) : (
        <View>
          <CText style={s.p}>{t('보호자 이메일')}: {sentTo}</CText>
          <Label>{t('보호자 이메일로 받은 숫자 6자리를 적어 주세요')}</Label>
          <CInput placeholder="123456" value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} accessibilityLabel={t('인증번호')}
            keyboardType="number-pad" inputMode="numeric" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={10}
            style={s.code} editable={!busy} />
          <CheckRow checked={agreeInfo} onChange={setAgreeInfo} disabled={busy} label={t('위 내용을 읽고 자녀의 개인정보 수집·이용에 동의해요')} />
          <CheckRow checked={agreeGuardian} onChange={setAgreeGuardian} disabled={busy} label={t('저는 이 자녀의 법정대리인(부모님 등)이에요')} />
          <CButton label={busy ? t('확인 중…') : t('동의하기')} onPress={agree} disabled={busy} color={colors.green} />
          <View style={s.row}>
            <CButton small label={wait > 0 ? t('다시 받기 ({n}초)', { n: wait }) : t('다시 받기')} onPress={() => send(sentTo)}
              disabled={busy || wait > 0} color={colors.card} />
            <CButton small label={t('이메일 바꾸기')} onPress={() => { setSentTo(null); setSentAt(null); setCode(''); }} disabled={busy}
              color={colors.card} />
          </View>
        </View>
      )}
      <CButton small label={t('취소')} onPress={onCancel} disabled={busy} color={colors.card} style={{ marginTop: 14, alignSelf: 'flex-start' }} />
    </View>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 6 },
  p: { fontSize: 18, lineHeight: 23, color: colors.inkSoft, marginBottom: 10 },
  terms: { borderLeftWidth: 3, borderColor: colors.yellow, paddingLeft: 10, marginBottom: 14 },
  item: { fontSize: 16, lineHeight: 21, color: colors.ink, marginBottom: 4 },
  code: { fontSize: 28, letterSpacing: 6, textAlign: 'center' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 },
  check: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, marginBottom: 6 },
  box: { fontSize: 22 },
  checkText: { flex: 1, fontSize: 17, lineHeight: 21 },
  contact: { minHeight: 44, justifyContent: 'center', marginBottom: 10 },
  contactText: { fontSize: 16, color: colors.blue, textDecorationLine: 'underline' },
});
