// 목표 카드 한 장: 제목·설명·도장, 녹음 버튼, 듣기 조절
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CButton, CInput, CrayonBox, CText } from './crayon';
import { Stamp } from './Stamp';
import { fmt, PlayerBar } from './PlayerBar';
import { cleanTitle, describeGoal, Goal, TITLE_MAX } from '../goals';
import { colors, crayonPalette } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { formatDuration } from '../practice';
import { SHARING_ENABLED } from '../features';

export type PlayerState = { playing: boolean; current: number; duration: number; rate: number };

export function GoalCard(p: {
  goal: Goal; index: number; reduceMotion: boolean; stampAnimate: boolean;
  isRec: boolean; isCounting: boolean; recSeconds: number; busy: boolean; // busy: 다른 목표가 녹음/카운트 중
  selected: boolean; player: PlayerState;
  timerSec: number | null; // 이 목표의 ⏱ 타이머가 돌고 있으면 지금까지 몇 초인지, 아니면 null
  compare: 'none' | 'first' | 'three'; // 같은 곡의 더 이전 녹음: 없음 / 처음 것만 / 처음·직전 둘 다 → 🆚 비교 버튼
  onTimer: () => void; onCompare: () => void;
  onToggle: () => void; onDelete: () => void; onRecord: () => void; onSelect: () => void; onRename: (title: string) => void;
  onPlayToggle: () => void; onSkip: (sec: number) => void; onRate: (r: number) => void;
}) {
  const { goal, index } = p;
  const { t, tx } = useI18n();
  const [draft, setDraft] = useState<string | null>(null); // null = 보기, 글자 = 제목 고치는 중
  const saveTitle = () => {
    const clean = draft === null ? null : cleanTitle(draft);
    if (clean && clean !== goal.title) p.onRename(clean);
    setDraft(null);
  };
  const desc = describeGoal(goal.type, goal.details, t);
  const recLabel = p.isCounting ? `✋ ${t('취소')}` : p.isRec ? `⏹ ${t('정지')} ${fmt(p.recSeconds)}` : goal.recordingUri ? `🎙 ${t('다시 녹음')}` : `🎙 ${t('녹음')}`;
  return (
    <CrayonBox tilt={index % 2 ? 0.6 : -0.6} shape={index} shadow={crayonPalette[index % crayonPalette.length]} style={{ marginBottom: 16 }}>
      {draft !== null && (
        <View style={s.editRow}>
          <CInput style={{ flex: 1, minWidth: 0, textAlign: 'left' }} value={draft} onChangeText={setDraft} autoFocus maxLength={TITLE_MAX}
            onSubmitEditing={saveTitle} returnKeyType="done" accessibilityLabel={t('목표 제목 고치기')} />
          <CButton small label={t('저장')} color={colors.green} onPress={saveTitle} disabled={!cleanTitle(draft)} />
          <CButton small label={t('취소')} color={colors.card} onPress={() => setDraft(null)} />
        </View>
      )}
      <Pressable onPress={p.onToggle} onLongPress={p.onDelete} style={s.top}
        accessibilityRole="checkbox" accessibilityState={{ checked: goal.done }}
        accessibilityHint={t('누르면 일일수련 완료 도장, 길게 누르면 삭제')}>
        <View style={{ flex: 1 }}>
          {draft === null && <CText bold style={s.title}>{goal.title}</CText>}
          {!!desc && <CText style={s.desc}>{desc}</CText>}
          <CText style={s.meta}>
            {[tx(goal.instrument), tx(goal.type), SHARING_ENABLED && tx(goal.visibility), goal.date].filter(Boolean).join(' · ')}
            {goal.practiceSec ? ` · ⏱ ${formatDuration(goal.practiceSec)}` : ''}
          </CText>
        </View>
        <Stamp done={goal.done} animate={p.stampAnimate} reduceMotion={p.reduceMotion} />
      </Pressable>
      {/* 윗줄: 녹음·듣기 / 아랫줄: 타이머·비교·고치기·지우기 (타이머 글자 길이가 바뀌어도 줄이 바뀌지 않게) */}
      <View style={s.audioRow}>
        <CButton small label={recLabel} onPress={p.onRecord} disabled={p.busy}
          color={p.isRec ? colors.red : p.isCounting ? colors.yellow : colors.pink} textColor={p.isRec ? '#fff' : colors.ink}
          accessibilityLabel={p.isCounting ? t('카운트 취소') : p.isRec ? t('녹음 멈추기') : t('녹음하기')} />
        {goal.recordingUri && !p.isRec && !p.isCounting && !p.selected && (
          <CButton small label={`▶️ ${t('듣기')}`} color={colors.green} onPress={p.onSelect} accessibilityLabel={t('녹음 듣기')} />
        )}
      </View>
      <View style={s.audioRow}>
        <CButton small style={s.timerBtn} label={p.timerSec === null ? `⏱ ${t('연습 시작')}` : `⏹ ${formatDuration(p.timerSec)}`} onPress={p.onTimer}
          color={p.timerSec === null ? colors.sky : colors.orange}
          accessibilityLabel={p.timerSec === null ? t('연습 타이머 시작') : t('연습 타이머 멈추기 ({time})', { time: formatDuration(p.timerSec) })} />
        {p.compare !== 'none' && !p.isRec && !p.isCounting && (
          <CButton small label={`🆚 ${p.compare === 'three' ? t('처음·직전과 비교') : t('처음과 비교')}`} color={colors.yellow} onPress={p.onCompare}
            accessibilityLabel={p.compare === 'three' ? t('처음·직전 녹음과 지금 녹음 비교하기') : t('처음 녹음과 지금 녹음 비교하기')} />
        )}
        {draft === null && !p.isRec && !p.isCounting && (
          <>
            <CButton small label="✏️" color={colors.card} onPress={() => setDraft(goal.title)} accessibilityLabel={t('제목 고치기')} />
            <CButton small label="🗑" color={colors.card} onPress={p.onDelete} accessibilityLabel={t('목표 지우기')} />
          </>
        )}
      </View>
      {p.selected && goal.recordingUri && (
        <PlayerBar {...p.player} onToggle={p.onPlayToggle} onSkip={p.onSkip} onRate={p.onRate} />
      )}
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  top: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  title: { fontSize: 23, lineHeight: 26 },
  desc: { fontSize: 18, marginTop: 2 },
  meta: { fontSize: 15, color: colors.inkSoft, marginTop: 2 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 8 },
  audioRow: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
  timerBtn: { minWidth: 118 },
});
