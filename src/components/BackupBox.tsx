// 💾 기록 백업 (설정 창 안): 목표·연습 시간·도장·내 톤을 파일로 저장하고, 새 폰에서 되살리기 + 📦 녹음 모두 내보내기·다시 넣기
import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { backupName, readBackup, type Records } from '../backup';
import { pickBackupFile, saveBackupFile } from '../backupFile';
import { useI18n } from '../i18n/I18nProvider';
import { ON_MAC } from '../mac';
import { dayKey } from '../practice';
import type { ImportResult } from '../recordingExport';
import { colors } from '../theme';
import { CButton, CrayonBox, CText } from './crayon';

/** make: 지금 기록을 백업 글자로, restore: 합치고 새로 더한 목표·도장·톤 수를 돌려줌 */
export type BackupActions = {
  make: () => string; restore: (b: Records) => { goals: number; stamps: number; tones: number };
  recordings: number; // 녹음이 있는 목표 수
  exportAll: (onProgress: (done: number, total: number) => void) => Promise<{ saved: number; failed: number } | null>; // 취소하면 null
  importAll: (onProgress: (done: number, total: number) => void) => Promise<ImportResult | null>; // 취소하면 null
};
type Note = { ok: boolean; text: string };

export function BackupBox({ actions }: { actions: BackupActions }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note | null>(null);
  const [exportNote, setExportNote] = useState<Note | null>(null);
  const [progress, setProgress] = useState<{ of: 'export' | 'import'; text: string } | null>(null);

  // 결과는 알림창 대신 이 상자 안에 보여 줌 (창 위에 창이 겹치면 아이폰에서 안 뜰 수 있음)
  // 맥은 파일을 고르는 동안에는 잠그지 않음 (창이 답 없이 사라지면 버튼이 계속 잠김). 고른 뒤 일이 시작되면 잠금 (working)
  const run = async (work: () => Promise<Note | null>, show = setNote, lock = true) => {
    if (lock && !ON_MAC) setBusy(true);
    setNote(null);
    setExportNote(null);
    try {
      show(await work());
    } catch {
      show({ ok: false, text: t('잘 안 됐어요. 다시 시도해 주세요.') });
    }
    if (!lock) return;
    setProgress(null);
    setBusy(false);
  };
  const working = (of: 'export' | 'import') => (done: number, total: number) => {
    setBusy(true);
    setProgress({ of, text: `⏳ ${done + 1} / ${total}` });
  };
  // 저장은 버튼을 잠그지 않음: 아이폰 공유 창은 앱을 골랐다가 취소하면 끝났다고 알려 주지 않을 때가 있어서, 계속 잠겨 버림
  const save = () => run(async () => ((await saveBackupFile(backupName(dayKey(new Date())), actions.make())) ? { ok: true, text: t('백업 파일을 저장했어요.') } : null), setNote, false);
  const restore = () => run(async () => {
    const raw = await pickBackupFile();
    if (raw === null) return null;
    const b = readBackup(raw);
    if (b === 'bad') return { ok: false, text: t('이 앱의 백업 파일이 아니에요.') };
    if (b === 'newer') return { ok: false, text: t('더 새로운 앱에서 만든 백업이에요. 앱을 업데이트해 주세요.') };
    const n = actions.restore(b);
    return { ok: true, text: n.goals + n.stamps + n.tones ? t('되살렸어요! 더한 목표 {goals}개, 도장 {stamps}개, 톤 {tones}개', n) : t('이 백업의 기록은 이미 모두 있어요.') };
  });
  const exportAll = () => run(async () => {
    const r = await actions.exportAll(working('export'));
    if (!r) return null;
    return r.failed ? { ok: false, text: t('녹음 {n}개를 저장했고, {m}개는 저장하지 못했어요.', { n: r.saved, m: r.failed }) } : { ok: true, text: t('녹음 {n}개를 모두 저장했어요.', { n: r.saved }) };
  }, setExportNote);
  const importAll = () => run(async () => {
    const r = await actions.importAll(working('import'));
    if (!r) return null;
    const lines = [
      r.added && t('녹음 {n}개를 목표에 다시 넣었어요.', { n: r.added }),
      r.had && t('이미 녹음이 있어서 그대로 둔 목표: {n}개', { n: r.had }),
      r.unknown && t('맞는 목표를 찾지 못한 녹음: {n}개. 새 폰이라면 먼저 백업을 되살려 주세요.', { n: r.unknown }),
      r.failed && t('가져오지 못한 녹음: {n}개', { n: r.failed }),
    ].filter(Boolean);
    return { ok: !r.unknown && !r.failed && lines.length > 0, text: lines.join('\n') || t('이 폴더에는 녹음 파일이 없어요. 내보낼 때 만든 폴더를 골라 주세요.') };
  }, setExportNote);
  const result = (n: Note) => <CText bold style={s.result} accessibilityLiveRegion="polite">{n.ok ? '✅' : '⚠️'} {n.text}</CText>;

  return (
    <CrayonBox color={colors.card} shadow={colors.green} shape={2} style={{ marginTop: 18 }}>
      <CText bold style={s.h2} accessibilityRole="header">💾 {t('기록 백업')}</CText>
      <CText style={s.text}>{t('목표, 연습 시간, 도장 앨범, 내 톤을 파일 하나로 저장해요. 폰을 바꿔도 이 파일로 되살릴 수 있어요.')}</CText>
      <CButton label={t('백업 저장하기')} onPress={save} disabled={busy} color={colors.green} style={s.btn} />
      <CButton label={t('백업에서 되살리기')} onPress={restore} disabled={busy} color={colors.card} style={s.btn} />
      {note && result(note)}
      <CText style={s.note}>{t('되살려도 지금 있는 기록은 지워지지 않아요. 녹음 소리와 보관함 파일은 백업에 들어가지 않아요.')}</CText>
      <CText bold style={[s.h2, s.second]} accessibilityRole="header">📦 {t('녹음 내보내기')}</CText>
      <CText style={s.text}>{t('앱을 지우거나 폰을 바꾸면 녹음이 사라져요. 폴더를 고르면 그 안에 새 폴더를 만들어 모두 저장해요.')}</CText>
      <CButton label={progress?.of === 'export' ? progress.text : t('녹음 모두 내보내기 ({n}개)', { n: actions.recordings })} onPress={exportAll} disabled={busy || !actions.recordings}
        color={colors.sky} style={s.btn} />
      <CButton label={progress?.of === 'import' ? progress.text : t('내보낸 녹음 다시 넣기')} onPress={importAll} disabled={busy} color={colors.card} style={s.btn} />
      {exportNote && result(exportNote)}
      <CText style={s.note}>{t('새 폰에서는 백업을 먼저 되살린 다음, 내보낸 폴더를 골라 녹음을 다시 넣으세요. 이미 있는 녹음은 바뀌지 않아요.')}</CText>
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 8 },
  second: { marginTop: 24 },
  text: { fontSize: 18, lineHeight: 24 },
  btn: { marginTop: 10 },
  result: { fontSize: 18, lineHeight: 24, marginTop: 12 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 10, lineHeight: 19 },
});
