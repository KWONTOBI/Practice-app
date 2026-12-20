// 📅 연습 기록: 🔥 연속 기록, 최고 기록, 달력(연습한 날에 도장), 이번 달 연습 시간
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { CButton, CrayonBox, CText } from './crayon';
import { bestStreak, currentStreak, hoursMinutes, monthGrid, monthSummary, type PracticeLog } from '../practice';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import type { Msg } from '../i18n/messages';
import { msg } from '../i18n/fill';

const WEEKDAYS: Msg[] = [msg('일'), msg('월'), msg('화'), msg('수'), msg('목'), msg('금'), msg('토')];

export function RecordSheet({ visible, onClose, days, log, today }: {
  visible: boolean; onClose: () => void; days: Set<string>; log: PracticeLog; today: string;
}) {
  const { t } = useI18n();
  const [y0, m0] = today.split('-').map(Number);
  const [ym, setYm] = useState({ y: y0, m: m0 - 1 });
  const move = (n: number) => setYm(({ y, m }) => {
    const d = new Date(Date.UTC(y, m + n, 1));
    return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
  });
  const isThisMonth = ym.y === y0 && ym.m === m0 - 1;
  const streak = currentStreak(days, today);
  const best = bestStreak(days);
  const month = monthSummary(days, log, ym.y, ym.m);
  const time = (sec: number) => {
    const { h, m } = hoursMinutes(sec);
    return h > 0 ? t('{h}시간 {m}분', { h, m }) : t('{m}분', { m });
  };
  const total = Object.values(log).reduce((a, b) => a + b, 0);
  const close = () => { setYm({ y: y0, m: m0 - 1 }); onClose(); };

  return (
    <Sheet visible={visible} onClose={close} title={`📅 ${t('연습 기록')}`}>
      <View style={s.stats}>
        <Stat icon="🔥" big={String(streak)} small={t('연속 기록(일)')} color={colors.orange} />
        <Stat icon="🏆" big={String(best)} small={t('최고 기록(일)')} color={colors.yellow} />
        <Stat icon="⏱" big={time(total)} small={t('모은 연습 시간')} color={colors.sky} />
      </View>
      <CText style={s.cheer}>
        {streak === 0 ? t('오늘 연습하면 연속 기록이 시작돼요!') : days.has(today) ? t('오늘도 해냈어요! 내일도 이어 가요 🎉') : t('오늘 연습하면 {n}일째가 돼요!', { n: streak + 1 })}
      </CText>

      <CrayonBox color={colors.card} shadow={colors.green} style={{ marginTop: 10 }}>
        <View style={s.monthRow}>
          <CButton small label="◀" color={colors.card} onPress={() => move(-1)} accessibilityLabel={t('이전 달')} />
          <CText bold style={s.month}>{t('{y}년 {m}월', { y: ym.y, m: ym.m + 1 })}</CText>
          <CButton small label="▶" color={colors.card} onPress={() => move(1)} disabled={isThisMonth} accessibilityLabel={t('다음 달')} />
        </View>
        <View style={s.week}>
          {WEEKDAYS.map((w, i) => <CText key={w} style={[s.wd, i === 0 && { color: colors.red }]}>{t(w)}</CText>)}
        </View>
        {monthGrid(ym.y, ym.m).map((week, wi) => (
          <View key={wi} style={s.week}>
            {week.map((d, di) => {
              const on = !!d && days.has(d);
              const isToday = d === today;
              return (
                <View key={di} style={[s.cell, isToday && s.today]}
                  accessible={!!d} accessibilityLabel={d ? `${d}${on ? ` · ${t('연습한 날')}` : ''}` : undefined}>
                  {on && <View style={s.stamp} />}
                  {d && <CText bold={on} style={[s.num, on && s.numOn]}>{Number(d.slice(8))}</CText>}
                  {on && <CText bold style={s.check}>✔</CText>}
                </View>
              );
            })}
          </View>
        ))}
        <CText style={s.sum}>{t('이번 달: 연습한 날 {d}일 · {time}', { d: month.days, time: time(month.sec) })}</CText>
      </CrayonBox>
      <CText style={s.note}>{t('⏱ 연습 타이머를 쓰거나 도장을 받은 날이 연습한 날로 기록돼요.')}</CText>
    </Sheet>
  );
}

function Stat({ icon, big, small, color }: { icon: string; big: string; small: string; color: string }) {
  return (
    <CrayonBox color={colors.card} shadow={color} style={{ flex: 1 }} innerStyle={s.statInner}>
      <CText style={s.icon}>{icon}</CText>
      <CText bold style={s.big}>{big}</CText>
      <CText style={s.small}>{small}</CText>
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  stats: { flexDirection: 'row', gap: 8, marginTop: 8 },
  statInner: { flex: 1, justifyContent: 'center', paddingHorizontal: 6 },
  icon: { fontSize: 22, textAlign: 'center' },
  big: { fontSize: 19, textAlign: 'center', marginTop: 2 },
  small: { fontSize: 13, color: colors.inkSoft, textAlign: 'center' },
  cheer: { fontSize: 19, textAlign: 'center', marginTop: 12 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 },
  month: { fontSize: 22 },
  week: { flexDirection: 'row' },
  wd: { flex: 1, textAlign: 'center', fontSize: 15, color: colors.inkSoft },
  cell: { flex: 1, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  today: { borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed' },
  num: { fontSize: 16 },
  numOn: { color: colors.red },
  stamp: { position: 'absolute', width: '78%', aspectRatio: 1, borderRadius: 999, borderWidth: 2.5, borderColor: colors.red,
    borderStyle: 'solid', transform: [{ rotate: '-14deg' }] },
  check: { position: 'absolute', top: -2, right: 0, color: colors.red, fontSize: 14 },
  sum: { fontSize: 16, color: colors.inkSoft, textAlign: 'center', marginTop: 8 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 12, textAlign: 'center' },
});
