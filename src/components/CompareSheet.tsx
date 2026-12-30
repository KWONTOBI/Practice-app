// 🆚 처음 vs 지금: 같은 곡(같은 연습 거리)의 가장 처음 녹음, 직전 녹음, 이번 녹음을 나란히 듣기.
// 하나를 틀면 나머지는 멈춰서, 번갈아 누르며 비교할 수 있음. (녹음이 2개뿐이면 처음·지금만)
import { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { AudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Sheet } from './Sheet';
import { CButton, CrayonBox, CText } from './crayon';
import { Knob } from './Knob';
import { fmt } from './PlayerBar';
import { applyListenVolume, setListenVolume, useListenGain, useListenVolume } from '../audio/listenVolume';
import { describeGoal, Goal } from '../goals';
import { colors } from '../theme';
import { useAudioPlayer } from '../audio/player';
import { KEEP_ALIVE } from '../audio/session';
import { useI18n } from '../i18n/I18nProvider';
import { playableUri } from '../recordingFiles';

export type ComparePair = { first: Goal; previous: Goal | null; now: Goal };

export function CompareSheet({ pair, onClose }: { pair: ComparePair | null; onClose: () => void }) {
  const { t, tx } = useI18n();
  const a = useAudioPlayer(null, KEEP_ALIVE);
  const b = useAudioPlayer(null, KEEP_ALIVE);
  const c = useAudioPlayer(null, KEEP_ALIVE);
  const volume = useListenVolume(); // 셋을 같은 크기로 들어야 비교가 되니 노브는 하나
  useListenGain(a);
  useListenGain(b);
  useListenGain(c);
  const firstUri = pair?.first.recordingUri;
  const prevUri = pair?.previous?.recordingUri;
  const nowUri = pair?.now.recordingUri;

  useEffect(() => {
    // 웹·윈도우는 저장소에서 꺼내 와야 해서 기다렸다가 넣음 (휴대폰은 바로)
    const load = (p: AudioPlayer, uri?: string) => {
      if (uri) playableUri(uri).then((u) => { p.replace({ uri: u }); applyListenVolume(p); }).catch(() => {});
    };
    load(a, firstUri);
    load(c, prevUri);
    load(b, nowUri);
  }, [a, b, c, firstUri, prevUri, nowUri]);

  const close = () => { a.pause(); b.pause(); c.pause(); onClose(); };
  if (!pair) return null;
  const desc = describeGoal(pair.now.type, pair.now.details, t);
  return (
    <Sheet visible onClose={close} title={`🆚 ${pair.previous ? t('처음 · 직전 · 지금') : t('처음 vs 지금')}`}>
      <CText style={s.what}>{pair.now.title}{desc ? `\n${desc}` : ''}{`\n${tx(pair.now.instrument)}`}</CText>
      <View style={s.volume}><Knob small label={t('음량')} value={volume} onChange={setListenVolume} color={colors.green} /></View>
      <Side label={`🌱 ${t('처음')}`} date={pair.first.date} player={a} others={[b, c]} color={colors.sky} />
      {pair.previous && <Side label={`🌿 ${t('직전')}`} date={pair.previous.date} player={c} others={[a, b]} color={colors.green} />}
      <Side label={`🌳 ${t('지금')}`} date={pair.now.date} player={b} others={[a, c]} color={colors.yellow} />
      <CText style={s.tip}>{t('번갈아 들어 보면 그동안 얼마나 늘었는지 들려요. 👂')}</CText>
    </Sheet>
  );
}

function Side({ label, date, player, others, color }: { label: string; date: string; player: AudioPlayer; others: AudioPlayer[]; color: string }) {
  const { t } = useI18n();
  const st = useAudioPlayerStatus(player);
  const pct = st.duration > 0 ? Math.min(100, (st.currentTime / st.duration) * 100) : 0;
  const toggle = () => {
    if (st.playing) return player.pause();
    others.forEach((o) => o.pause());
    if (st.didJustFinish || (st.duration > 0 && st.currentTime >= st.duration - 0.05)) player.seekTo(0);
    player.play();
  };
  return (
    <CrayonBox color={colors.card} shadow={color} style={s.box}>
      <View style={s.row}>
        <View style={{ flex: 1 }}>
          <CText bold style={s.label}>{label}</CText>
          <CText style={s.date}>{date}</CText>
        </View>
        <CButton label={st.playing ? `⏸ ${t('멈춤')}` : `▶️ ${t('듣기')}`} color={colors.green} onPress={toggle} />
        <CButton small label="⏮" color={colors.card} onPress={() => player.seekTo(0)} accessibilityLabel={t('처음부터')} />
      </View>
      <View style={s.track}><View style={[s.fill, { width: `${pct}%` }]} /></View>
      <CText style={s.time}>{fmt(st.currentTime)} / {fmt(st.duration)}</CText>
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  what: { fontSize: 19, marginVertical: 8, lineHeight: 24 },
  volume: { alignItems: 'center' },
  box: { marginTop: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 24 },
  date: { fontSize: 15, color: colors.inkSoft },
  track: { height: 12, borderWidth: 2, borderColor: colors.ink, borderRadius: 8, backgroundColor: '#fff', overflow: 'hidden', marginTop: 10 },
  fill: { height: '100%', backgroundColor: colors.green },
  time: { fontSize: 15, color: colors.inkSoft, textAlign: 'right', marginTop: 4 },
  tip: { fontSize: 17, color: colors.inkSoft, marginTop: 16, textAlign: 'center' },
});
