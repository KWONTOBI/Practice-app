// 🎚 목표에 톤 연결하기: 그 목표의 연습 타이머나 녹음을 시작하면 이 톤이 저절로 켜짐
import { StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { CButton, CText, OptionChips } from './crayon';
import type { Goal } from '../goals';
import { useRig } from '../tone/RigProvider';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export function GoalToneSheet({ goal, onClose, onLink, busy }: {
  goal: Goal | null; onClose: () => void; onLink: (goalId: string, toneId: string | null) => void;
  /** 녹음 중: 소리를 바꾸지 않게 */
  busy: boolean;
}) {
  const { t } = useI18n();
  const { tones, rig, phase, tone } = useRig();
  const linked = tones.list.find((x) => x.id === goal?.toneId);
  const playing = !!linked && rig.toneId === linked.id && phase === 'on';
  return (
    <Sheet visible={!!goal} onClose={onClose} title={`🎚 ${t('목표에 톤 연결')}`}>
      {goal && (
        <>
          <CText bold style={s.goal}>{goal.title}</CText>
          <CText style={s.text}>{t('이 목표의 연습 타이머나 녹음을 시작하면 고른 톤이 저절로 켜져요.')}</CText>
          <View style={{ marginTop: 12 }}>
            <OptionChips wrap options={[{ id: '', label: t('연결 안 함') }, ...tones.list.map((x) => ({ id: x.id, label: x.name }))]}
              value={linked?.id ?? ''} onChange={(id) => onLink(goal.id, id || null)} label={t('내 톤')} />
          </View>
          {linked && (playing ? <CText style={s.text}>🔊 {t('지금 이 톤이 켜져 있어요.')}</CText>
            : <CButton label={`▶ ${t('이 톤 지금 켜기')}`} onPress={() => tone.wake(linked.id)} disabled={busy || phase === 'starting'} color={colors.yellow} style={{ alignSelf: 'flex-start' }} />)}
          <CText style={s.small}>{t('톤은 🎸 Rig 화면에서 만들고 고칠 수 있어요.')}</CText>
        </>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  goal: { fontSize: 22, marginTop: 4 },
  text: { fontSize: 18, lineHeight: 24, marginTop: 4 },
  small: { fontSize: 15, color: colors.inkSoft, marginTop: 14 },
});
