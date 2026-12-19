// 목표 카드 한 장: 제목·설명·도장, 녹음 버튼, 듣기 조절
import { Pressable, StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText } from './crayon';
import { Stamp } from './Stamp';
import { fmt, PlayerBar } from './PlayerBar';
import { describeGoal, Goal } from '../goals';
import { colors, crayonPalette } from '../theme';

export type PlayerState = { playing: boolean; current: number; duration: number; rate: number };

export function GoalCard(p: {
  goal: Goal; index: number; reduceMotion: boolean; stampAnimate: boolean;
  isRec: boolean; isCounting: boolean; recSeconds: number; busy: boolean; // busy: 다른 목표가 녹음/카운트 중
  selected: boolean; player: PlayerState;
  onToggle: () => void; onDelete: () => void; onRecord: () => void; onSelect: () => void;
  onPlayToggle: () => void; onSkip: (sec: number) => void; onRate: (r: number) => void;
}) {
  const { goal, index } = p;
  const desc = describeGoal(goal.type, goal.details);
  const recLabel = p.isCounting ? '✋ 취소' : p.isRec ? `⏹ 정지 ${fmt(p.recSeconds)}` : goal.recordingUri ? '🎙 다시 녹음' : '🎙 녹음';
  return (
    <CrayonBox tilt={index % 2 ? 0.6 : -0.6} shape={index} shadow={crayonPalette[index % crayonPalette.length]} style={{ marginBottom: 16 }}>
      <Pressable onPress={p.onToggle} onLongPress={p.onDelete} style={s.top}
        accessibilityRole="checkbox" accessibilityState={{ checked: goal.done }}
        accessibilityHint="누르면 참 잘했어요 도장, 길게 누르면 삭제">
        <View style={{ flex: 1 }}>
          <CText bold style={s.title}>{goal.title}</CText>
          {!!desc && <CText style={s.desc}>{desc}</CText>}
          <CText style={s.meta}>{goal.instrument} · {goal.type} · {goal.visibility} · {goal.date}</CText>
        </View>
        <Stamp done={goal.done} animate={p.stampAnimate} reduceMotion={p.reduceMotion} />
      </Pressable>
      <View style={s.audioRow}>
        <CButton small label={recLabel} onPress={p.onRecord} disabled={p.busy}
          color={p.isRec ? colors.red : p.isCounting ? colors.yellow : colors.pink} textColor={p.isRec ? '#fff' : colors.ink}
          accessibilityLabel={p.isCounting ? '카운트 취소' : p.isRec ? '녹음 멈추기' : '녹음하기'} />
        {goal.recordingUri && !p.isRec && !p.isCounting && !p.selected && (
          <CButton small label="▶️ 듣기" color={colors.green} onPress={p.onSelect} accessibilityLabel="녹음 듣기" />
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
  audioRow: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap' },
});
