// 🎛 이펙터 칸 (Rig 창 안): 앱에 들어 있는 이펙터 6가지. 이름을 누르면 켜지고, 켠 것만 노브가 보임
// 순서 = 소리가 지나가는 순서: 게이트 → 컴프레서 → 오토와우 → (NAM·IR) → 코러스 → 딜레이 → 리버브
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { CrayonBox, CText, Label, OptionChips } from './crayon';
import { Knob } from './Knob';
import { TapTempoButton } from './TapTempoButton';
import { delayKnob, delayMsAt, delayMsOf, type FxName, type FxSettings } from '../tone/fx';
import { colors, wobbly } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const percent = (v: number) => `${Math.round(v * 100)}%`;

/** onChange의 on = 이펙터를 방금 켰는지 (소리도 같이 켜게) */
export function FxPanel({ fx, onChange }: { fx: FxSettings; onChange: (next: FxSettings, on: boolean) => void }) {
  const { t } = useI18n();
  const put = <N extends FxName>(name: N, p: Partial<FxSettings[N]>, on = false) => onChange({ ...fx, [name]: { ...fx[name], ...p } }, on);
  const pedals: { id: FxName; label: string; about: string; type?: ReactNode; knobs: ReactNode }[] = [
    {
      id: 'gate', label: t('노이즈 게이트'), about: t('연주를 쉴 때 나는 잡음을 막아요. 여린 음이 끊기면 낮추세요.'),
      knobs: <Knob label={t('세기')} value={fx.gate.amount} onChange={(amount) => put('gate', { amount })} show={percent} color={colors.pink} />,
    },
    {
      id: 'comp', label: t('컴프레서'), about: t('큰 소리는 누르고 작은 소리는 키워서 고르고 길게 만들어요.'),
      knobs: (
        <>
          <Knob label={t('서스테인')} value={fx.comp.sustain} onChange={(sustain) => put('comp', { sustain })} show={percent} color={colors.red} />
          <Knob label={t('음량')} value={fx.comp.level} onChange={(level) => put('comp', { level })} show={percent} color={colors.red} />
        </>
      ),
    },
    {
      id: 'wah', label: t('오토와우'), about: t('세게 칠수록 ‘와우’ 하고 소리가 활짝 열려요.'),
      knobs: (
        <>
          <Knob label={t('민감도')} value={fx.wah.sens} onChange={(sens) => put('wah', { sens })} show={percent} color={colors.yellow} />
          <Knob label={t('세기')} value={fx.wah.peak} onChange={(peak) => put('wah', { peak })} show={percent} color={colors.yellow} />
        </>
      ),
    },
    {
      id: 'chorus', label: t('코러스'), about: t('여러 대가 같이 치는 것처럼 넓고 맑게 만들어요.'),
      knobs: (
        <>
          <Knob label={t('빠르기')} value={fx.chorus.rate} onChange={(rate) => put('chorus', { rate })} show={percent} color={colors.sky} />
          <Knob label={t('깊이')} value={fx.chorus.depth} onChange={(depth) => put('chorus', { depth })} show={percent} color={colors.sky} />
          <Knob label={t('섞는 양')} value={fx.chorus.mix} onChange={(mix) => put('chorus', { mix })} show={percent} color={colors.sky} />
        </>
      ),
    },
    {
      id: 'delay', label: t('딜레이'),
      about: fx.delay.type === 'pingpong' ? t('메아리가 왼쪽·오른쪽으로 번갈아 튀어요. 이어폰으로 들으면 잘 들려요.') : t('낡은 테이프처럼 메아리가 점점 따뜻하고 어둡게 사라져요.'),
      type: (
        <OptionChips wrap options={[{ id: 'pingpong', label: t('핑퐁 딜레이') }, { id: 'tape', label: t('테이프 딜레이') }] as const}
          value={fx.delay.type} onChange={(type) => put('delay', { type })} label={t('딜레이')} />
      ),
      knobs: (
        <>
          <Knob label={t('간격')} value={delayKnob(fx.delay.ms)} onChange={(k) => put('delay', { ms: delayMsAt(k) })} step={0.01} show={() => `${fx.delay.ms} ms`} color={colors.green} />
          <Knob label={t('반복')} value={fx.delay.repeat} onChange={(repeat) => put('delay', { repeat })} show={percent} color={colors.green} />
          <Knob label={t('섞는 양')} value={fx.delay.mix} onChange={(mix) => put('delay', { mix })} show={percent} color={colors.green} />
          <TapTempoButton label={`👆 ${t('탭 템포')}`} onBpm={(bpm) => put('delay', { ms: delayMsOf(bpm) })} style={s.tap} accessibilityLabel={`${t('간격')}: ${t('탭 템포')}`} />
        </>
      ),
    },
    {
      id: 'reverb', label: t('리버브'),
      about: fx.reverb.type === 'spring' ? t('기타 앰프 속 용수철처럼 찰랑거리는 울림이에요.') : fx.reverb.type === 'hall' ? t('큰 공연장처럼 넓고 긴 울림이에요.') : t('녹음실의 철판 울림처럼 밝고 촘촘해요.'),
      type: (
        <OptionChips wrap options={[{ id: 'spring', label: t('스프링 리버브') }, { id: 'hall', label: t('홀 리버브') }, { id: 'plate', label: t('플레이트 리버브') }] as const}
          value={fx.reverb.type} onChange={(type) => put('reverb', { type })} label={t('리버브')} />
      ),
      knobs: (
        <>
          <Knob label={t('길이')} value={fx.reverb.size} onChange={(size) => put('reverb', { size })} show={percent} color={colors.orange} />
          <Knob label={t('섞는 양')} value={fx.reverb.mix} onChange={(mix) => put('reverb', { mix })} show={percent} color={colors.orange} />
        </>
      ),
    },
  ];
  return (
    <>
      <Label section>{`🎛 ${t('이펙터')}`}</Label>
      <CText style={s.small}>{t('이름을 누르면 켜지고, 다시 누르면 꺼져요.')}</CText>
      <View style={s.board}>
        {pedals.map((p, i) => {
          const on = fx[p.id].on;
          return (
            <Pressable key={p.id} onPress={() => put(p.id, { on: !on }, !on)} accessibilityRole="switch" aria-checked={on} accessibilityLabel={p.label}
              style={({ pressed }) => [s.pedal, wobbly(i), on && s.pedalOn, pressed && { opacity: 0.6 }]}>
              <View style={[s.lamp, on && { backgroundColor: colors.red }]} />
              <CText bold={on} style={s.name}>{p.label}</CText>
            </Pressable>
          );
        })}
      </View>
      {pedals.filter((p) => fx[p.id].on).map((p) => (
        <CrayonBox key={p.id} color={colors.card} shadow={colors.green} style={{ marginTop: 10 }}>
          <CText bold style={s.title}>{p.label}</CText>
          <CText style={s.small}>{p.about}</CText>
          {p.type}
          <View style={s.knobs}>{p.knobs}</View>
        </CrayonBox>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  small: { fontSize: 15, color: colors.inkSoft, marginBottom: 4 },
  board: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  pedal: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 44, paddingHorizontal: 12, paddingVertical: 5,
    borderWidth: 2, borderStyle: 'dashed', borderColor: colors.inkSoft, backgroundColor: colors.card, maxWidth: '100%' },
  pedalOn: { borderStyle: 'solid', borderColor: colors.ink, borderWidth: 2.5, backgroundColor: colors.yellow },
  lamp: { width: 11, height: 11, borderRadius: 6, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.paper },
  name: { fontSize: 18, flexShrink: 1 },
  title: { fontSize: 19 },
  knobs: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly', alignItems: 'center', columnGap: 8, rowGap: 14, marginTop: 8 },
  tap: { alignSelf: 'center' },
});
