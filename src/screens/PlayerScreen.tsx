// 플레이어 탭: 내 폰/컴퓨터의 노래 불러오기 → 속도 50~150%(1% 단위) → A-B 구간 반복 → 노래에 맞춰 톡톡(탭 템포)으로 BPM 재서 메트로놈에 맞추기
import { useEffect, useRef, useState } from 'react';
import { LayoutChangeEvent, Pressable, StyleSheet, View } from 'react-native';
import { type AudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { CButton, CrayonBox, CText, Label } from '../components/crayon';
import { Knob } from '../components/Knob';
import { RateRow } from '../components/RateRow';
import { ScreenScroll, gap } from '../components/ScreenScroll';
import { TapTempoButton } from '../components/TapTempoButton';
import { useDialog } from '../dialog';
import { playFrom } from '../player/backing';
import { setBackingSong, useBackingSettings } from '../player/backingStore';
import { MIX_SUPPORTED } from '../player/mix';
import { useKeepRate } from '../player/useKeepRate';
import { colors } from '../theme';
import { clampMetroBpm, MetronomeSettings } from '../metronome/metronome';
import type { MetronomeEngine } from '../metronome/useMetronome';
import {
  ABLoop, bpmAtOriginal, bpmAtRate, EMPTY_LOOP, fmtTime, fmtTimeFine,
  loopJumpTarget, nudgeLoop, RATE_MAX, RATE_MIN, setLoopA, setLoopB,
} from '../player/practice';
import { useI18n } from '../i18n/I18nProvider';
import { LibrarySheet } from '../components/LibrarySheet';
import { useLibrary } from '../library/LibraryProvider';
import { findItem, type LibItem } from '../library/library';
import { loadSetting, saveSetting } from '../storage';
import { useAudioPlayer } from '../audio/player';
import { KEEP_ALIVE, setMode, SOUND_MODE } from '../audio/session';
import { parseVolume, PLAYER_VOLUME_KEY, volumeGain } from '../audio/volume';

const RATE_PRESETS = [50, 60, 70, 80, 90, 100];
const SKIP = 5; // 초

// 재생기 음량 바꾸기 (React 화면 코드 밖에서 바꿔야 검사기가 허락함)
function setGain(p: AudioPlayer, v: number) {
  p.volume = v;
}

type Song = { id: string; uri: string; name: string };
/** 마지막에 듣던 노래 (보관함 id) → 앱을 다시 켜면 그대로 불러옴 */
const LAST_SONG_KEY = 'practice-app/player/last-song/v1';
const parseId = (raw: string | null) => {
  try {
    const v: unknown = raw ? JSON.parse(raw) : null;
    return typeof v === 'string' && v.length <= 100 ? v : null;
  } catch {
    return null;
  }
};

export function PlayerScreen({ metro, onMetro, engine }: {
  metro: MetronomeSettings; onMetro: (s: MetronomeSettings) => void; engine: MetronomeEngine;
}) {
  const { dialogView } = useDialog();
  const { t } = useI18n();
  const player = useAudioPlayer(null, { updateInterval: 50, ...KEEP_ALIVE });
  const status = useAudioPlayerStatus(player);
  const [picked, setSong] = useState<Song | null>(null);
  const [rate, setRate] = useState(100);
  const [volume, setVolume] = useState(1);
  const [loop, setLoop] = useState<ABLoop>(EMPTY_LOOP);
  const [found, setFound] = useState<number | null>(null); // 두드려 잰 원래 곡 BPM
  const [libOpen, setLibOpen] = useState(false);
  const [lost, setLost] = useState<LibItem | null>(null); // 파일을 찾지 못한 노래
  const [broken, setBroken] = useState<string | null>(null); // 지금 노래를 못 여는 까닭
  const library = useLibrary();
  const restored = useRef(false);
  const { ready, lib } = library;
  // 보관함에서 지운 노래는 플레이어에서도 내림
  const song = picked && (!ready || findItem(lib, picked.id)) ? picked : null;

  const duration = status.duration || 0;
  const current = status.currentTime || 0;

  // 안드로이드는 못 연 까닭을 알린 바로 다음 소식에서 지워 버려서, 노래가 열리거나 바뀔 때까지 따로 기억해 둠
  useEffect(() => {
    const sub = player.addListener('playbackStatusUpdate', (s) => {
      if (s.error) setBroken(s.error);
      else if (s.isLoaded) setBroken(null);
    });
    return () => sub.remove();
  }, [player]);

  // 속도: 노래를 바꾸거나 속도를 바꿀 때마다 적용 (음 높이는 그대로 유지)
  useEffect(() => {
    if (song) player.setPlaybackRate(rate / 100, 'high');
  }, [player, song, rate]);
  useKeepRate(player, status, rate / 100);

  // 🎧 목표 화면에서 녹음할 때 이 노래를 녹음에 같이 넣을 수 있게 알려 둠
  const loopA = loop.on ? loop.a : null;
  const { auto } = useBackingSettings();
  useEffect(() => { setBackingSong(song ? { player, uri: song.uri, name: song.name, rate, loopA, setRate } : null); }, [player, song, rate, loopA]);
  useEffect(() => () => setBackingSong(null), []);

  // 노래 음량 노브: 웹은 노래를 바꾸면 음량이 처음으로 돌아가서 노래가 바뀔 때도 다시 맞춤
  useEffect(() => { setGain(player, volumeGain(volume)); }, [player, song, volume]);
  useEffect(() => { loadSetting(PLAYER_VOLUME_KEY, parseVolume).then(setVolume); }, []);
  const changeVolume = (v: number) => {
    setVolume(v);
    saveSetting(PLAYER_VOLUME_KEY, v).catch(() => {});
  };

  // 구간 반복: B를 지나면 A로 되돌아감. 노래 끝까지 가버려도 A로.
  useEffect(() => {
    if (loop.on && loop.a !== null && status.didJustFinish) {
      player.seekTo(loop.a);
      player.play();
      return;
    }
    if (!status.playing) return;
    const to = loopJumpTarget(loop, current);
    if (to !== null) player.seekTo(to);
  }, [current, status.playing, status.didJustFinish, loop, player]);

  const load = async (it: LibItem, remember = true) => {
    const uri = await library.uriOf(it).catch(() => null);
    if (!uri) {
      setLost(it);
      return;
    }
    setLost(null);
    setBroken(null);
    player.pause();
    player.replace({ uri });
    setSong({ id: it.id, uri, name: it.name });
    setLoop(EMPTY_LOOP);
    setFound(null);
    if (remember) saveSetting(LAST_SONG_KEY, it.id).catch(() => {});
  };

  // 앱을 켜면 마지막 노래를 다시 불러옴 (재생은 하지 않음)
  useEffect(() => {
    if (!ready || restored.current) return;
    restored.current = true;
    loadSetting(LAST_SONG_KEY, parseId).then((id) => {
      const it = findItem(lib, id);
      if (it && it.kind === 'mp3') load(it, false);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, lib]);
  useEffect(() => {
    if (picked && !song) player.pause();
  }, [picked, song, player]);

  const togglePlay = async () => {
    if (!song) return;
    if (status.playing) return player.pause();
    await setMode(SOUND_MODE).catch(() => {});
    const from = playFrom(current, duration, loopA);
    if (from !== current) await player.seekTo(from);
    player.play();
  };

  const seek = (t: number) => player.seekTo(Math.max(0, Math.min(duration || t, t)));

  const metroBpm = found ? clampMetroBpm(bpmAtRate(found, rate)) : null;

  return (
    <ScreenScroll title={`🎧 ${t('노래 연습 플레이어')}`} sub={t('노래를 불러와서 느리게, 구간 반복으로 따라 쳐봐요')}>
      <CrayonBox style={gap} shadow={colors.pink}>
        <CButton label={song ? `📚 ${t('다른 노래 불러오기')}` : `📚 ${t('노래 불러오기')}`} color={colors.yellow} onPress={() => setLibOpen(true)} />
        <CText bold style={s.title} numberOfLines={2}>{song ? `🎵 ${song.name}` : t('mp3, m4a, wav 같은 음악 파일을 골라주세요')}</CText>
        {lost && findItem(lib, lost.id) && (
          <CText bold style={s.error} accessibilityLiveRegion="polite">{`⚠️ ${lost.name}\n${t('이 노래를 열지 못했어요. 다른 파일로 골라 주세요.')}`}</CText>
        )}
        {song && broken && (
          <CText bold style={s.error} accessibilityLiveRegion="polite">{`⚠️ ${t('이 노래를 열지 못했어요. 다른 파일로 골라 주세요.')}\n(${t('자세히')}: ${broken})`}</CText>
        )}

        <Timeline current={current} duration={duration} loop={loop} onSeek={seek} label={t('재생 위치 {now} / {total}', { now: fmtTime(current), total: fmtTime(duration) })} />
        <CText style={s.time}>{fmtTime(current)} / {fmtTime(duration)}</CText>

        <View style={s.row}>
          <CButton small label={`⏪ ${t('{n}초', { n: SKIP })}`} color={colors.sky} onPress={() => seek(current - SKIP)} disabled={!song} accessibilityLabel={t('{n}초 뒤로', { n: SKIP })} />
          <CButton label={status.playing ? `⏸ ${t('멈춤')}` : `▶️ ${t('재생')}`} color={colors.green} onPress={togglePlay} disabled={!song} style={{ flex: 1 }} />
          <CButton small label={`${t('{n}초', { n: SKIP })} ⏩`} color={colors.sky} onPress={() => seek(current + SKIP)} disabled={!song} accessibilityLabel={t('{n}초 앞으로', { n: SKIP })} />
        </View>
        {/* 노래와 메트로놈을 같이 틀 때 크기를 따로 맞춤 */}
        <View style={s.knobs}>
          <Knob label={`🎵 ${t('노래 음량')}`} value={volume} onChange={changeVolume} color={colors.green} />
          <Knob label={`🥁 ${t('메트로놈 음량')}`} value={metro.volume} onChange={(v) => onMetro({ ...metro, volume: v })} />
        </View>
        {song && MIX_SUPPORTED && <CText style={s.tip}>🎙 {auto ? t('📒 목표에서 녹음을 시작하면 이 노래도 같이 시작해요.') : t('노래를 틀어 놓고 📒 목표에서 녹음하면 노래도 같이 녹음돼요.')}</CText>}
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.yellow} shape={1}>
        <RateRow rate={rate} setRate={setRate} />
        <View style={[s.row, s.wrap]}>
          {RATE_PRESETS.map((p) => (
            <CButton key={p} small label={`${p}%`} color={p === rate ? colors.yellow : colors.card} onPress={() => setRate(p)} shape={p / 10} />
          ))}
        </View>
        <CText style={s.tip}>{t('{min}%까지 1%씩 내릴 수 있어요. (최대 {max}%)', { min: RATE_MIN, max: RATE_MAX })}</CText>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.sky} shape={2}>
        <Label>{t('구간 반복 (A → B)')}</Label>
        <View style={s.row}>
          <CButton small label={`A ${loop.a !== null ? fmtTimeFine(loop.a) : t('찍기')}`} color={colors.pink} disabled={!song}
            onPress={() => setLoop((l) => setLoopA(l, current))} accessibilityLabel={t('지금 위치를 {p}로', { p: 'A' })} style={{ flex: 1 }} />
          <CButton small label={`B ${loop.b !== null ? fmtTimeFine(loop.b) : t('찍기')}`} color={colors.pink} disabled={!song}
            onPress={() => setLoop((l) => setLoopB(l, current))} accessibilityLabel={t('지금 위치를 {p}로', { p: 'B' })} style={{ flex: 1 }} />
        </View>
        {loop.a !== null && loop.b !== null && (
          <View style={[s.row, s.wrap]}>
            <CText style={s.tip}>A</CText>
            <CButton small label="-0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'a', -0.5, duration))} accessibilityLabel={t('{p} {n}초 앞으로', { p: 'A', n: 0.5 })} />
            <CButton small label="+0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'a', 0.5, duration))} accessibilityLabel={t('{p} {n}초 뒤로', { p: 'A', n: 0.5 })} />
            <CText style={s.tip}>  B</CText>
            <CButton small label="-0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'b', -0.5, duration))} accessibilityLabel={t('{p} {n}초 앞으로', { p: 'B', n: 0.5 })} />
            <CButton small label="+0.5" color={colors.card} onPress={() => setLoop((l) => nudgeLoop(l, 'b', 0.5, duration))} accessibilityLabel={t('{p} {n}초 뒤로', { p: 'B', n: 0.5 })} />
          </View>
        )}
        <View style={s.row}>
          <CButton small label={loop.on ? `🔁 ${t('반복 켜짐')}` : `🔁 ${t('반복 꺼짐')}`} color={loop.on ? colors.green : colors.card}
            disabled={loop.b === null} onPress={() => setLoop((l) => ({ ...l, on: !l.on }))} style={{ flex: 1 }} />
          <CButton small label={t('지우기')} color={colors.card} disabled={loop.a === null} onPress={() => setLoop(EMPTY_LOOP)} />
        </View>
        <CText style={s.tip}>{t('재생하면서 연습할 부분 시작에서 A, 끝에서 B를 누르세요.')}</CText>
      </CrayonBox>

      <CrayonBox style={gap} shadow={colors.green}>
        <Label>{t('박자 재기 → 메트로놈 맞추기')}</Label>
        <TapTempoButton label={`👆 ${t('노래에 맞춰 톡톡')}`} onBpm={(b) => setFound(bpmAtOriginal(b, rate))}
          accessibilityLabel={t('탭 템포: 박자에 맞춰 여러 번 누르세요')} />
        <CText style={s.tip}>{t('노래를 틀고 박자에 맞춰 톡톡 두드려요. 8번쯤 두드리면 정확해져요.')}</CText>
        {found && metroBpm && (
          <>
            <CText bold style={[s.found, { textAlign: 'center', marginTop: 8 }]}>♩ = {metroBpm}</CText>
            <CButton label={`🥁 ${t('메트로놈을 {n} BPM으로', { n: metroBpm })}`} color={colors.yellow} onPress={() => onMetro({ ...metro, bpm: metroBpm })} />
            {rate !== 100 && <CText style={s.tip}>{t('지금 속도 {n}%에 맞춰서 계산했어요.', { n: rate })}</CText>}
          </>
        )}
        <View style={[s.row, { marginTop: 8 }]}>
          <CButton small label={engine.running ? `■ ${t('메트로놈 끄기 ({n})', { n: metro.bpm })}` : `🥁 ${t('메트로놈 켜기 ({n})', { n: metro.bpm })}`}
            color={engine.running ? colors.pink : colors.card} onPress={engine.toggle} style={{ flex: 1 }} />
        </View>
      </CrayonBox>
      {dialogView}
      <LibrarySheet visible={libOpen} onClose={() => setLibOpen(false)} kinds={['mp3']} pick={(it) => load(it)} selectedId={song?.id} />
    </ScreenScroll>
  );
}

/** 진행 막대: 누른 곳으로 이동. A-B 구간은 분홍색으로 표시 */
function Timeline({ current, duration, loop, onSeek, label }: { current: number; duration: number; loop: ABLoop; onSeek: (t: number) => void; label: string }) {
  const [width, setWidth] = useState(0);
  const pct = (t: number) => `${duration > 0 ? Math.min(100, Math.max(0, (t / duration) * 100)) : 0}%` as const;
  return (
    <Pressable onLayout={(e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width)} disabled={!duration}
      onPress={(e) => {
        // 웹의 누르기 신호에는 locationX가 없어서 offsetX를 씀
        const x = e.nativeEvent.locationX ?? (e.nativeEvent as unknown as { offsetX: number }).offsetX;
        if (width > 0 && Number.isFinite(x)) onSeek((x / width) * duration);
      }}
      accessibilityRole="adjustable" accessibilityLabel={label}
      style={s.track} hitSlop={10}>
      {loop.a !== null && loop.b !== null && (
        <View pointerEvents="none" style={[s.loopZone, { left: pct(loop.a), width: pct(loop.b - loop.a) }, !loop.on && { opacity: 0.35 }]} />
      )}
      <View pointerEvents="none" style={[s.fill, { width: pct(current) }]} />
      {loop.a !== null && <View pointerEvents="none" style={[s.mark, { left: pct(loop.a) }]} />}
      {loop.b !== null && <View pointerEvents="none" style={[s.mark, { left: pct(loop.b) }]} />}
    </Pressable>
  );
}

const s = StyleSheet.create({
  title: { fontSize: 18, marginTop: 10, marginBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  wrap: { flexWrap: 'wrap' },
  knobs: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-evenly', gap: 10, marginTop: 14 },
  time: { fontSize: 15, color: colors.inkSoft, textAlign: 'right', marginTop: 2 },
  tip: { fontSize: 15, color: colors.inkSoft, marginTop: 4 },
  error: { fontSize: 16, color: colors.red, marginTop: 4 },
  found: { fontSize: 34 },
  track: { height: 22, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 10, backgroundColor: '#fff', overflow: 'hidden', marginTop: 4 },
  fill: { position: 'absolute', left: 0, top: 0, bottom: 0, backgroundColor: colors.green, opacity: 0.8 },
  loopZone: { position: 'absolute', top: 0, bottom: 0, backgroundColor: colors.pink },
  mark: { position: 'absolute', top: 0, bottom: 0, width: 3, marginLeft: -1, backgroundColor: colors.red },
});
