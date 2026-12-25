// 🎚 내 톤 칸 (Rig 창 안): 지금 Rig 소리를 이름 붙여 저장하고, 이름을 눌러 한 번에 바꿈
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CButton, CInput, CrayonBox, CText, Label, OptionChips } from './crayon';
import { AU_SUPPORTED } from '../tone/live';
import { cleanToneName, MAX_TONE_NAME, MAX_TONES, nextToneNumber, resolveTone, sameTone } from '../tone/tones';
import { useRig } from '../tone/RigProvider';
import { useLibrary } from '../library/LibraryProvider';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import type { useDialog } from '../dialog';

/** onPicked: 톤을 골랐을 때 (소리가 꺼져 있으면 켜려고). busy: 녹음 중 (바꾸면 녹음이 끊김) */
export function TonePanel({ busy, notify, onPicked }: { busy: boolean; notify: ReturnType<typeof useDialog>['showDialog']; onPicked: () => void }) {
  const { t } = useI18n();
  const { lib } = useLibrary();
  const { rig, tones, tone } = useRig();
  const [draft, setDraft] = useState<{ id: string | null; name: string } | null>(null); // 이름 쓰는 중 (id = 이름을 바꿀 톤, null = 새 톤)
  const { list, before } = tones;
  const now = list.find((x) => x.id === rig.toneId);
  const changed = !!now && !sameTone(rig, now, lib, AU_SUPPORTED);
  const missing = now ? resolveTone(now, lib, AU_SUPPORTED).missing : [];
  const full = list.length >= MAX_TONES;

  const pick = (id: string) => { if (!busy && tone.pick(id, true)) onPicked(); };
  const submit = () => {
    if (!draft || !cleanToneName(draft.name)) return;
    if (draft.id) tone.rename(draft.id, draft.name);
    else tone.save(draft.name);
    setDraft(null);
  };
  const newName = () => t('톤 {n}', { n: nextToneNumber(list, (n) => t('톤 {n}', { n })) });
  const askOverwrite = (id: string, name: string) => notify(t('지금 소리로 바꿔 저장할까요?'), t('‘{name}’에 저장했던 소리는 사라져요.', { name }), [
    { text: t('취소'), style: 'cancel' },
    { text: t('저장'), onPress: () => tone.overwrite(id) },
  ]);
  const askRemove = (id: string, name: string) => notify(t('이 톤을 지울까요?'), t('저장한 ‘{name}’만 지워지고, 지금 소리와 보관함 파일은 그대로예요.', { name }), [
    { text: t('취소'), style: 'cancel' },
    { text: t('지우기'), style: 'destructive', onPress: () => tone.remove(id) },
  ]);

  return (
    <>
      <Label section>{`🎚 ${t('내 톤')}`}</Label>
      <CrayonBox color={colors.card} shadow={now ? colors.green : colors.inkSoft}>
        {list.length > 0 ? (
          <View style={busy && s.off} pointerEvents={busy ? 'none' : 'auto'}>
            <OptionChips wrap options={list.map((x) => ({ id: x.id, label: x.name }))} value={now?.id ?? ''} onChange={pick} label={t('내 톤')} />
          </View>
        ) : <CText style={s.small}>{t('지금 Rig 소리를 ‘클린’, ‘솔로’처럼 이름 붙여 저장해 두면 한 번에 바꿀 수 있어요.')}</CText>}
        {busy && <CText style={s.small}>{t('녹음 중에는 톤을 바꿀 수 없어요.')}</CText>}
        {missing.length > 0 && <CText style={s.warn}>⚠️ {t('이 톤에 쓰던 파일이 보관함에 없어요: {names}. 같은 이름으로 다시 넣고 톤을 한 번 더 누르면 돼요.', { names: missing.join(', ') })}</CText>}
        {changed && <CText style={s.small}>{t('저장한 뒤로 소리를 바꿨어요. 톤을 한 번 더 누르면 저장한 소리로 돌아가요.')}</CText>}
        {draft ? (
          <View style={s.edit}>
            <CInput style={s.input} value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} autoFocus selectTextOnFocus maxLength={MAX_TONE_NAME}
              onSubmitEditing={submit} returnKeyType="done" accessibilityLabel={t('톤 이름')} placeholder={t('톤 이름')} />
            <CButton small label={t('저장')} color={colors.green} onPress={submit} disabled={!cleanToneName(draft.name)} />
            <CButton small label={t('취소')} color={colors.card} onPress={() => setDraft(null)} />
          </View>
        ) : (
          <View style={s.row}>
            <CButton small label={`💾 ${t('새 톤으로 저장')}`} onPress={() => setDraft({ id: null, name: newName() })} disabled={full} color={colors.yellow} />
            {now && <CButton small label={`🔄 ${t('지금 소리로 바꿔 저장')}`} onPress={() => askOverwrite(now.id, now.name)} color={changed ? colors.yellow : colors.card} />}
            {now && <CButton small label="✏️" onPress={() => setDraft({ id: now.id, name: now.name })} color={colors.card} accessibilityLabel={t('톤 이름 바꾸기')} />}
            {now && <CButton small label="🗑" onPress={() => askRemove(now.id, now.name)} color={colors.card} accessibilityLabel={t('톤 지우기')} />}
            {before && <CButton small label={`↩️ ${t('바꾸기 전 소리로')}`} onPress={() => pick(before.id)} disabled={busy} color={colors.card} />}
          </View>
        )}
        {full && <CText style={s.small}>{t('톤은 {n}개까지 저장할 수 있어요.', { n: MAX_TONES })}</CText>}
        {list.length > 0 && <CText style={s.small}>{t('목표 카드의 🎚 버튼으로 톤을 연결해 두면, 그 목표를 연습할 때 저절로 켜져요.')}</CText>}
      </CrayonBox>
    </>
  );
}

const s = StyleSheet.create({
  small: { fontSize: 15, color: colors.inkSoft, marginTop: 4 },
  warn: { fontSize: 15, color: colors.red, marginTop: 4 },
  off: { opacity: 0.4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  edit: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6, marginTop: 8 },
  input: { flexGrow: 1, flexBasis: 150, minWidth: 0, marginBottom: 0, textAlign: 'left' },
});
