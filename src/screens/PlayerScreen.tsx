// 플레이어 탭: 내 폰/컴퓨터의 노래 불러오기 → 속도 50~150%(1% 단위) → A-B 구간 반복 → 박자(BPM) 찾아서 메트로놈에 맞추기
import { useCallback, useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, Pressable, StyleSheet, View } from 'react-native';
import { setAudioModeAsync, useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import * as DocumentPicker from 'expo-document-picker';
import { CButton, CrayonBox, CText, Label } from '../components/crayon';
import { ScreenScroll, gap } from '../components/ScreenScroll';
import { useDialog } from '../dialog';
import { colors } from '../theme';
import { clampMetroBpm, MetronomeSettings } from '../metronome/metronome';
import type { MetronomeEngine } from '../metronome/useMetronome';
import {
  ABLoop, bpmAtRate, clampRate, createEnvelopeCollector, createStreamCollector, detectBpm, EMPTY_LOOP, energyEnvelope, fmtTime, fmtTimeFine,
  loopJumpTarget, nudgeLoop, RATE_MAX, RATE_MIN, setLoopA, setLoopB,
} from '../player/practice';

const RATE_PRESETS = [50, 60, 70, 80, 90, 100];
const SKIP = 5; // 초
const LISTEN_SECONDS = 12; // 폰에서 박자 찾을 때 들어보는 시간
const PLAY_MODE = { playsInSilentMode: true, shouldRouteThroughEarpiece: false };

type Song = { uri: string; name: string };
type BpmResult = { bpm: number; confidence: number };

export function PlayerScreen({ metro, onMetro, engine }: {
  metro: MetronomeSettings; onMetro: (s: MetronomeSettings) => void; engine: MetronomeEngine;
}) {
  const { showDialog, dialogView } = useDialog();
  const player = useAudioPlayer(null, { updateInterval: 50 });
  const status = useAudioPlayerStatus(player);
  const [song, setSong] = useState<Song | null>(null);
  const [rate, setRate] = useState(100);
  const [loop, setLoop] = useState<ABLoop>(EMPTY_LOOP);
  const [found, setFound] = useState<BpmResult | null>(null);
  const [detecting, setDetecting] = useState<number | null>(null); // 진행률 0~1, null = 안 하는 중
  const cancelDetect = useRef<(() => void) | null>(null);
  const webCancelled = useRef(false);

  const duration = status.duration || 0;
  const current = status.currentTime || 0;

  // 속도: 노래를 바꾸거나 속도를 바꿀 때마다 적용 (음 높이는 그대로 유지)
  useEffect(() => {
    if (song && detecting === null) player.setPlaybackRate(rate / 100, 'high');
  }, [player, song, rate, detecting]);

  // 구간 반복: B를 지나면 A로 되돌아감. 노래 끝까지 가버려도 A로.
  useEffect(() => {
    if (detecting !== null) return;
    if (loop.on && loop.a !== null && status.didJustFinish) {
      player.seekTo(loop.a);
      player.play();
      return;
    }
    if (!status.playing) return;
    const to = loopJumpTarget(loop, current);
    if (to !== null) player.seekTo(to);
  }, [current, status.playing, status.didJustFinish, loop, player, detecting]);

  useEffect(() => () => cancelDetect.current?.(), []);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: 'audio/*', copyToCacheDirectory: true, base64: false });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    player.pause();
    player.replace({ uri: a.uri });
    setSong({ uri: a.uri, name: a.name });
    setLoop(EMPTY_LOOP);
    setFound(null);
  };

  const togglePlay = async () => {
    if (!song) return;
    if (status.playing) return player.pause();
    await setAudioModeAsync(PLAY_MODE).catch(() => {});
    if (duration > 0 && current >= duration - 0.2) await player.seekTo(loop.on && loop.a !== null ? loop.a : 0);
    player.play();
  };

  const seek = (t: number) => player.seekTo(Math.max(0, Math.min(duration || t, t)));

  // ───── 박자 찾기 ─────
  const finishDetect = useCallback((r: BpmResult | null) => {
    cancelDetect.current = null;
    setDetecting(null);
    if (r) setFound(r);
    else showDialog('박자를 못 찾았어요 🥲', '드럼이나 리듬이 뚜렷한 부분에서 다시 해보세요. (조용한 부분은 어려워요)');
  }, [showDialog]);

  const detectWeb = async (uri: string) => {
    webCancelled.current = false;
    setDetecting(0.3);
    try {
      const buf = await (await fetch(uri)).arrayBuffer();
      const ctx = new AudioContext();
      const audio = await ctx.decodeAudioData(buf);
      ctx.close();
      // 곡의 4분의 1 지점부터 최대 40초 (앞부분 인트로는 박자가 흐린 경우가 많음)
      const sr = audio.sampleRate;
      const from = Math.floor(Math.min(audio.duration * 0.25, 30) * sr);
      const len = Math.min(audio.length - from, 40 * sr);
      const mono = new Float32Array(len);
      for (let c = 0; c < audio.numberOfChannels; c++) {
        const ch = audio.getChannelData(c);
        for (let i = 0; i < len; i++) mono[i] += ch[from + i] / audio.numberOfChannels;
      }
      if (!webCancelled.current) finishDetect(detectBpm(energyEnvelope(mono, sr)));
    } catch {
      if (!webCancelled.current) finishDetect(null);
    }
  };

  const detectNative = () => {
    // 아이폰: 소리 조각에 시각이 없어서(항상 0) 받은 양으로 시간 계산 / 안드로이드: 조각마다 재생 위치(밀리초)가 옴
    if (!player.isAudioSamplingSupported) {
      showDialog('이 기기에서는 박자 찾기가 안 돼요 🥲', '메트로놈 탭의 👆 탭 템포로 노래에 맞춰 톡톡 눌러 보세요.');
      return;
    }
    const ios = Platform.OS === 'ios';
    const stream = createStreamCollector();
    const stamped = createEnvelopeCollector();
    const seconds = () => (ios ? stream.seconds() : stamped.seconds());
    const wasPlaying = status.playing;
    player.setPlaybackRate(1, 'high'); // 원래 빠르기로 들어야 정확
    player.setAudioSamplingEnabled(true);
    const sub = player.addListener('audioSampleUpdate', (d) => {
      const chs = d.channels;
      if (!chs.length) return;
      const n = chs[0].frames.length;
      const mono = new Float32Array(n);
      for (const ch of chs) for (let i = 0; i < n; i++) mono[i] += (ch.frames[i] ?? 0) / chs.length;
      if (ios) stream.push(mono, Date.now());
      else stamped.push(mono, d.timestamp / 1000);
    });
    setAudioModeAsync(PLAY_MODE).catch(() => {});
    player.play();
    const startedAt = Date.now();
    let done = false;
    const stop = () => {
      if (done) return;
      done = true;
      clearInterval(timer);
      sub.remove();
      player.setAudioSamplingEnabled(false);
      if (!wasPlaying) player.pause();
    };
    const timer = setInterval(() => {
      const got = seconds();
      setDetecting(Math.min(1, got / LISTEN_SECONDS));
      if (got >= LISTEN_SECONDS) {
        stop();
        finishDetect(detectBpm(ios ? stream.envelope() : stamped.envelope()));
      } else if (Date.now() - startedAt > (LISTEN_SECONDS + 10) * 1000) {
        stop();
        finishDetect(null); // 소리 조각이 안 들어옴 (이 기기에서 지원 안 될 수도)
      }
    }, 400);
    cancelDetect.current = stop;
    setDetecting(0);
  };

  /** 박자 찾기 그만두기 (결과 없이) */
  const stopDetect = () => {
    cancelDetect.current?.();
    cancelDetect.current = null;
    webCancelled.current = true;
    setDetecting(null);
  };

  const detect = () => {
    if (!song || detecting !== null) return;
    if (Platform.OS === 'web') detectWeb(song.uri);
    else detectNative();
  };

  const changeFound = (mul: number) => found && setFound({ ...found, bpm: Math.round(Math.min(300, Math.max(30, found.bpm * mul))) });
  const metroBpm = found ? clampMetroBpm(bpmAtRate(found.bpm, rate)) : null;
  const confText = found ? (found.confidence > 0.5 ? '확실해요' : found.confidence > 0.25 ? '아마도' : '긴가민가') : '';

  return (
    <ScreenScroll title="🎧 노래 연습 플레이어" sub="노래를 불러와서 느리게, 구간 반복으로 따라 쳐봐요">
      <CrayonBox style={gap} shadow={colors.pink}>
        <CButton label={song ? '📂 다른 노래 불러오기' : '📂 노래 불러오기'} color={colors.yellow} onPress={pick} disabled={detecting !== null} />
        <CText bold style={s.title} numberOfLines={2}>{song ? `🎵 ${song.name}` : 'mp3, m4a, wav 같은 음악 파일을 골라주세요'}</CText>

        <Timeline current={current} duration={duration} loop={loop} onSeek={seek} />
        <CText style={s.time}>{fmtTime(current)} / {fmtTime(duration)}</CText>

        <View style={s.row}>
          <CButton small label={`⏪ ${SKIP}초`} color={colors.sky} onPress={() => seek(current - SKIP)} disabled={!song} accessibilityLabel={`${SKIP}초 뒤로`} />
          <CButton label={status.playing ? '⏸ 멈춤' : '▶️ 재생'} color={colors.green} onPress={togglePlay} disabled={!song || detecting !== null} style={{ flex: 1 }} />
          <CButton small label={`${SKIP}초 ⏩`} color={colors.sky} onPress={() => seek(current + SKIP)} disabled={!song} accessibilityLabel={`${SKIP}초 앞으로`} />
        </View>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.yellow} shape={1}>
        <Label>속도 (음 높이는 그대로)</Label>
        <View style={s.row}>
          <CButton small label="-10" color={colors.card} onPress={() => setRate((r) => clampRate(r - 10))} accessibilityLabel="10% 느리게" />
          <CButton small label="-1" color={colors.card} onPress={() => setRate((r) => clampRate(r - 1))} accessibilityLabel="1% 느리게" />
          <CText bold style={s.rate} accessibilityLabel={`속도 ${rate}퍼센트`}>{rate}%</CText>
          <CButton small label="+1" color={colors.card} onPress={() => setRate((r) => clampRate(r + 1))} accessibilityLabel="1% 빠르게" />
          <CButton small label="+10" color={colors.card} onPress={() => setRate((r) => clampRate(r + 10))} accessibilityLabel="10% 빠르게" />
        </View>
        <View style={[s.row, s.wrap]}>
          {RATE_PRESETS.map((p) => (
            <CButton key={p} small label={`${p}%`} color={p === rate ? colors.yellow : colors.card} onPress={() => setRate(p)} shape={p / 10} />
          ))}
        </View>
        <CText style={s.tip}>{RATE_MIN}%까지 1%씩 내릴 수 있어요. (최대 {RATE_MAX}%)</CText>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.sky} shape={2}>
        <Label>구간 반복 (A → B)</Label>
        <View style={s.row}>
          <CButton small label={`A ${loop.a !== null ? fmtTimeFine(loop.a) : '찍기'}`} color={colors.pink} disabled={!song}
            onPress={() => setLoop((l) => setLoopA(l, current))} accessibilityLabel="지금 위치를 A로" style={{ flex: 1 }} />
          <CButton small label={`B ${loop.b !== null ? fmtTimeFine(loop.b) : '찍기'}`} color={colors.pink} disabled={!song}
            onPress={() => setLoop((l) => setLoopB(l, current))} accessibilityLabel="지금 위치를 B로" style={{ flex: 1 }} />
        </View>
        {loop.a !== null && loop.b !== null && (
          <View style={[s.row, s.wrap]}>
            <CText style={s.tip}>A</CText>
            <CButton small label="-0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'a', -0.5, duration))} accessibilityLabel="A 0.5초 앞으로" />
            <CButton small label="+0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'a', 0.5, duration))} accessibilityLabel="A 0.5초 뒤로" />
            <CText style={s.tip}>  B</CText>
            <CButton small label="-0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'b', -0.5, duration))} accessibilityLabel="B 0.5초 앞으로" />
            <CButton small label="+0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'b', 0.5, duration))} accessibilityLabel="B 0.5초 뒤로" />
          </View>
        )}
        <View style={s.row}>
          <CButton small label={loop.on ? '🔁 반복 켜짐' : '🔁 반복 꺼짐'} color={loop.on ? colors.green : colors.card}
            disabled={loop.b === null} onPress={() => setLoop((l) => ({ ...l, on: !l.on }))} style={{ flex: 1 }} />
          <CButton small label="지우기" color={colors.card} disabled={loop.a === null} onPress={() => setLoop(EMPTY_LOOP)} />
        </View>
        <CText style={s.tip}>재생하면서 연습할 부분 시작에서 A, 끝에서 B를 누르세요.</CText>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.green}>
        <Label>박자 찾기 → 메트로놈 맞추기</Label>
        {detecting === null ? (
          <CButton label="👂 이 노래 박자 찾기" color={colors.sky} onPress={detect} disabled={!song} />
        ) : (
          <View style={s.row}>
            <CText bold style={{ flex: 1, fontSize: 19 }}>👂 듣는 중… {Math.round(detecting * 100)}%</CText>
            <CButton small label="✋ 그만 찾기" color={colors.pink} onPress={stopDetect} accessibilityLabel="박자 찾기 멈추기" />
          </View>
        )}
        {Platform.OS !== 'web' && detecting === null && !found && (
          <CText style={s.tip}>지금 위치부터 {LISTEN_SECONDS}초 동안 원래 속도로 들어보고 찾아요. 드럼이 나오는 부분에서 해보세요.</CText>
        )}
        {found && (
          <>
            <View style={[s.row, { justifyContent: 'center', marginTop: 8 }]}>
              <CButton small label="÷2" color={colors.card} onPress={() => changeFound(0.5)} accessibilityLabel="절반으로" />
              <View style={{ alignItems: 'center', minWidth: 120 }}>
                <CText bold style={s.found}>♩ = {found.bpm}</CText>
                <CText style={s.tip}>{confText}</CText>
              </View>
              <CButton small label="×2" color={colors.card} onPress={() => changeFound(2)} accessibilityLabel="두 배로" />
            </View>
            <CText style={s.tip}>너무 느리거나 빠르게 나오면 ÷2, ×2를 눌러 고쳐요.</CText>
            <CButton label={`🥁 메트로놈을 ${metroBpm} BPM으로`} color={colors.yellow} onPress={() => metroBpm && onMetro({ ...metro, bpm: metroBpm })} />
            {rate !== 100 && <CText style={s.tip}>지금 속도 {rate}%에 맞춰서 계산했어요.</CText>}
          </>
        )}
        <View style={[s.row, { marginTop: 8 }]}>
          <CButton small label={engine.running ? `■ 메트로놈 끄기 (${metro.bpm})` : `🥁 메트로놈 켜기 (${metro.bpm})`}
            color={engine.running ? colors.pink : colors.card} onPress={engine.toggle} style={{ flex: 1 }} />
        </View>
      </CrayonBox>
      {dialogView}
    </ScreenScroll>
  );
}

/** 진행 막대: 누른 곳으로 이동. A-B 구간은 분홍색으로 표시 */
function Timeline({ current, duration, loop, onSeek }: { current: number; duration: number; loop: ABLoop; onSeek: (t: number) => void }) {
  const [width, setWidth] = useState(0);
  const pct = (t: number) => `${duration > 0 ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%` as const;
  return (
    <Pressable onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} disabled={!duration}
      onPress={(e) => width > 0 && onSeek((e.nativeEvent.locationX / width) * duration)}
      accessibilityRole="adjustable" accessibilityLabel={`재생 위치 ${fmtTime(current)} / ${fmtTime(duration)}`}
      style={s.track} hitSlop={10}>
      {loop.a !== null && loop.b !== null && (
        <View style={[s.loopZone, { left: pct(loop.a), width: pct(loop.b - loop.a) }, !loop.on && { opacity: 0.35 }]} />
      )}
      <View style={[s.fill, { width: pct(current) }]} />
      {loop.a !== null && <View style={[s.mark, { left: pct(loop.a) }]} />}
      {loop.b !== null && <View style={[s.mark, { left: pct(loop.b) }]} />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 18, marginTop: 10, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  wrap: { flexWrap: 'wrap' },
  time: { fontSize: 15, color: colors.inkSoft, textAlign: 'right', marginTop: 2 },
  rate: { fontSize: 36, minWidth: 84, textAlign: 'center' },
  tip: { fontSize: 15, color: colors.inkSoft, marginTop: 4 },
  found: { fontSize: 34 },
  track: { height: 22, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 10, backgroundColor: '#fff', overflow: 'hidden', marginTop: 4 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.green, opacity: 0.8 },
  loopZone: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.pink },
  mark: { position: 'absolute', top: 0, bottom: 0, width: 3, marginLeft: -1, backgroundColor: colors.red },
});
