// ⚙️ 설정 창: 🔌 소리 장치, 언어 고르기 (폰 언어 따라가기 + 14개 언어), 도장 색, ⏰ 연습 알림, 처음 안내 다시 보기, 이 앱을 만든 이유, 💾 기록 백업, 약관·개인정보처리방침, 📜 오픈소스 라이선스.
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText } from './crayon';
import { LEGAL_URLS, PURPOSE } from '../onboarding';
import { BackupBox, type BackupActions } from './BackupBox';
import { DeviceBox } from './DeviceBox';
import { Licenses } from './Licenses';
import { Sheet } from './Sheet';
import { StampFace } from './Stamp';
import { INKS, type InkChoice } from '../stamps';
import { colors, crayonPalette, wobbly } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { LangChoice, LANGUAGES, languageName } from '../i18n/languages';
import { shiftReminderTime, type Reminder } from '../practice';
import { REMINDERS_SUPPORTED } from '../reminders';
import { appVersion } from '../tone/live';

// 빨리 고르는 알림 시각 (시, 분). 그 밖의 시각은 시·분 +/− 버튼으로
const REMINDER_TIMES: [number, number][] = [[7, 0], [12, 0], [18, 0], [20, 0], [21, 0], [22, 0]];
const hhmm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;

export const APP_NAME = 'Practice and peace';
const VERSION = appVersion();

export function SettingsSheet({ visible, onClose, onShowOnboarding, reminder, onReminderChange, ink, onInkChange, backup }: {
  visible: boolean; onClose: () => void; onShowOnboarding: () => void; reminder: Reminder; onReminderChange: (r: Reminder) => void;
  ink: InkChoice; onInkChange: (ink: InkChoice) => void; backup: BackupActions;
}) {
  const { t, choice, setChoice, deviceLang } = useI18n();
  const [licenses, setLicenses] = useState(false); // 📜 라이선스 쪽을 보는 중
  const close = () => { setLicenses(false); onClose(); };
  const options: { id: LangChoice; label: string }[] = [
    { id: 'auto', label: `📱 ${t('폰 언어 따라가기')} (${languageName(deviceLang)})` },
    ...LANGUAGES.map((l) => ({ id: l.code, label: l.name })),
  ];
  // 창 위에 창을 겹치지 않고 같은 창의 내용만 바꿈. 안드로이드 뒤로 가기는 설정으로
  if (licenses) {
    return (
      <Sheet visible={visible} onClose={close} onBack={() => setLicenses(false)} title={`📜 ${t('오픈소스 라이선스')}`} page="licenses">
        <Licenses onBack={() => setLicenses(false)} />
      </Sheet>
    );
  }
  return (
    <Sheet visible={visible} onClose={close} title={`⚙️ ${t('설정')}`} page="settings">
      <DeviceBox />

      <CrayonBox color={colors.card} shadow={colors.green} style={s.gap}>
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

      <CrayonBox color={colors.card} shadow={colors.red} shape={1} style={s.gap}>
        <CText bold style={s.h2} accessibilityRole="header">🎨 {t('도장 색')}</CText>
        <View accessibilityRole="radiogroup" accessibilityLabel={t('도장 색')} style={s.inks}>
          {INKS.map((x, i) => {
            const on = x.id === ink;
            return (
              <Pressable key={x.id} onPress={() => onInkChange(x.id)} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={t(x.name)}
                style={({ pressed }) => [s.ink, wobbly(i), on && s.inkOn, pressed && { transform: [{ scale: 0.95 }] }]}>
                <StampFace kind="dove" ink={x.id} />
                <CText bold={on} style={s.inkName}>{on ? '✓ ' : ''}{t(x.name)}</CText>
              </Pressable>
            );
          })}
        </View>
        <CText style={s.note}>{t('앞으로 찍는 도장부터 이 색으로 찍혀요. 가끔은 여기에 없는 비밀 색도 나와요!')}</CText>
      </CrayonBox>

      {REMINDERS_SUPPORTED && (
        <CrayonBox color={colors.card} shadow={colors.orange} shape={3} style={s.gap}>
          <CText bold style={s.h2} accessibilityRole="header">⏰ {t('연습 알림')}</CText>
          <CText style={s.note}>{t('매일 정한 시각에 알려 드려요. 그날 이미 연습했으면 알림이 오지 않아요.')}</CText>
          <CButton label={reminder.on ? `🔔 ${t('켜짐')}` : `🔕 ${t('꺼짐')}`} color={reminder.on ? colors.green : colors.card} style={s.btn}
            accessibilityLabel={`${t('연습 알림')}: ${reminder.on ? t('켜짐') : t('꺼짐')}`}
            onPress={() => onReminderChange({ ...reminder, on: !reminder.on })} />
          {reminder.on && (
            <View style={s.timeBox}>
              <CText bold style={s.time} accessibilityLiveRegion="polite" accessibilityLabel={`${t('알림 시각')} ${hhmm(reminder.hour, reminder.minute)}`}>
                {hhmm(reminder.hour, reminder.minute)}
              </CText>
              {/* 시: ±1시간 / 분: ±1분, ±10분 */}
              <View style={s.stepRow}>
                <CText style={s.stepName}>{t('몇 시')}</CText>
                <CButton small label="−1" color={colors.card} onPress={() => onReminderChange(shiftReminderTime(reminder, -60))} accessibilityLabel={t('1시간 앞당기기')} />
                <CButton small label="+1" color={colors.card} onPress={() => onReminderChange(shiftReminderTime(reminder, 60))} accessibilityLabel={t('1시간 미루기')} />
              </View>
              <View style={s.stepRow}>
                <CText style={s.stepName}>{t('몇 분')}</CText>
                <CButton small label="−10" color={colors.card} onPress={() => onReminderChange(shiftReminderTime(reminder, -10))} accessibilityLabel={t('{n}분 앞당기기', { n: 10 })} />
                <CButton small label="−1" color={colors.card} onPress={() => onReminderChange(shiftReminderTime(reminder, -1))} accessibilityLabel={t('{n}분 앞당기기', { n: 1 })} />
                <CButton small label="+1" color={colors.card} onPress={() => onReminderChange(shiftReminderTime(reminder, 1))} accessibilityLabel={t('{n}분 미루기', { n: 1 })} />
                <CButton small label="+10" color={colors.card} onPress={() => onReminderChange(shiftReminderTime(reminder, 10))} accessibilityLabel={t('{n}분 미루기', { n: 10 })} />
              </View>
            </View>
          )}
          {reminder.on && (
            <View style={[s.links, { marginTop: 10 }]} accessibilityRole="radiogroup" accessibilityLabel={t('알림 시각')}>
              {REMINDER_TIMES.map(([h, m], i) => {
                const on = reminder.hour === h && reminder.minute === m;
                return (
                  <CButton key={i} small label={hhmm(h, m)} shape={i} color={on ? colors.yellow : colors.card}
                    accessibilityLabel={`${t('알림 시각')} ${hhmm(h, m)}${on ? ` ✓` : ''}`}
                    onPress={() => onReminderChange({ ...reminder, hour: h, minute: m })} />
                );
              })}
            </View>
          )}
        </CrayonBox>
      )}

      <BackupBox actions={backup} />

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
          <CButton small label={t('오픈소스 라이선스')} onPress={() => setLicenses(true)} color={colors.card} />
        </View>
      </CrayonBox>
      {/* 문의·시험할 때 어느 빌드인지 알 수 있게 버전 (빌드 번호) */}
      <CText style={s.about}>{APP_NAME}{VERSION ? `  ${VERSION}` : ''}</CText>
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
  inks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' },
  ink: { width: 96, alignItems: 'center', paddingVertical: 8, borderWidth: 2, borderColor: 'transparent' },
  inkOn: { borderColor: colors.ink, backgroundColor: '#FFF0B8' },
  inkName: { fontSize: 17, marginTop: 4 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 10, lineHeight: 19 },
  gap: { marginTop: 18 },
  btn: { marginTop: 10 },
  purpose: { fontSize: 18, lineHeight: 26, marginTop: 6 },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  timeBox: { alignItems: 'center', marginTop: 10, gap: 6 },
  time: { fontSize: 44, lineHeight: 50 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepName: { fontSize: 18, width: 28, textAlign: 'center' },
  about: { textAlign: 'center', color: colors.inkSoft, fontSize: 16, marginTop: 16 },
});
