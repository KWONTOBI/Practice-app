// 💾 기록 백업 (설정 창 안): 목표·연습 시간·도장을 파일로 저장하고, 새 폰에서 되살리기
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { backupName, readBackup, type Records } from '../backup';
import { pickBackupFile, saveBackupFile } from '../backupFile';
import { useI18n } from '../i18n/I18nProvider';
import { dayKey } from '../practice';
import { colors } from '../theme';
import { CButton, CrayonBox, CText } from './crayon';

/** make: 지금 기록을 백업 글자로, restore: 합치고 새로 더한 목표·도장 수를 돌려줌 */
export type BackupActions = { make: () => string; restore: (b: Records) => { goals: number; stamps: number } };

export function BackupBox({ actions }: { actions: BackupActions }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  // 결과는 알림창 대신 이 상자 안에 보여 줌 (창 위에 창이 겹치면 아이폰에서 안 뜰 수 있음)
  const run = async (work: () => Promise<{ ok: boolean; text: string } | null>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote(await work());
    } catch {
      setNote({ ok: false, text: t('잘 안 됐어요. 다시 시도해 주세요.') });
    }
    setBusy(false);
  };
  const save = () => run(async () => ((await saveBackupFile(backupName(dayKey(new Date())), actions.make())) ? { ok: true, text: t('백업 파일을 저장했어요.') } : null));
  const restore = () => run(async () => {
    const raw = await pickBackupFile();
    if (raw === null) return null;
    const b = readBackup(raw);
    if (b === 'bad') return { ok: false, text: t('이 앱의 백업 파일이 아니에요.') };
    if (b === 'newer') return { ok: false, text: t('더 새로운 앱에서 만든 백업이에요. 앱을 업데이트해 주세요.') };
    const n = actions.restore(b);
    return { ok: true, text: n.goals + n.stamps ? t('되살렸어요! 더한 목표 {goals}개, 도장 {stamps}개', n) : t('이 백업의 목표와 도장은 이미 모두 있어요.') };
  });

  return (
    <CrayonBox color={colors.card} shadow={colors.green} shape={2} style={{ marginTop: 18 }}>
      <CText bold style={s.h2} accessibilityRole="header">💾 {t('기록 백업')}</CText>
      <CText style={s.text}>{t('목표, 연습 시간, 도장 앨범을 파일 하나로 저장해요. 폰을 바꿔도 이 파일로 되살릴 수 있어요.')}</CText>
      <CButton label={t('백업 저장하기')} onPress={save} disabled={busy} color={colors.green} style={s.btn} />
      <CButton label={t('백업에서 되살리기')} onPress={restore} disabled={busy} color={colors.card} style={s.btn} />
      {note && <CText bold style={s.result} accessibilityLiveRegion="polite">{note.ok ? '✅' : '⚠️'} {note.text}</CText>}
      <CText style={s.note}>{t('되살려도 지금 있는 기록은 지워지지 않아요. 녹음 소리와 보관함 파일은 백업에 들어가지 않아요.')}</CText>
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 8 },
  text: { fontSize: 18, lineHeight: 24 },
  btn: { marginTop: 10 },
  result: { fontSize: 18, lineHeight: 24, marginTop: 12 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 10, lineHeight: 19 },
});
