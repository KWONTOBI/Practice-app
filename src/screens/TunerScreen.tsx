// 튜너 탭: 크로매틱(기본, 어떤 악기든 가장 가까운 음) / 줄 맞추기(악기·튜닝 고르기, 한 줄씩·한 번에). 기준음 듣기
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Platform, Pressable, StyleSheet, View } from 'react-native';
import { useAudioPlayer } from '../audio/player';
import { KEEP_ALIVE, PLAY_MODE, setMode } from '../audio/session';
import { useRig } from '../tone/RigProvider';
import { CButton, CrayonBox, CText, Label, OptionChips } from '../components/crayon';
import { ScreenScroll, gap } from '../components/ScreenScroll';
import { useDialog } from '../dialog';
import { colors, wobbly } from '../theme';
import { createRing, decimate, RefTone, rms, synthRef } from '../audio/dsp';
import { writeTempWav } from '../audio/tempSound';
import { analyzePoly, createPitchSmoother, detectNote, noteSamples, PolyString } from '../tuner/pitch';
import { levelBar } from '../tuner/channels';
import { centsBetween, clampA4, freqToMidi, IN_TUNE_CENTS, midiToFreq, nearestNote, noteLabel, noteName, octaveOf, solfege } from '../tuner/notes';
import {
  closestString, DEFAULT_TUNER, findTuning, INSTRUMENTS, parseTuner, REF_OCTAVES, TunerMode, TunerSettings, tuningMidis, tuningsFor,
} from '../tuner/tunings';
import { useMic, type MicListener } from '../tuner/useMic';
import { loadSetting, saveSetting, TOOL_KEYS } from '../storage';
import { useI18n } from '../i18n/I18nProvider';
import { ON_MAC } from '../mac';
import { msg, type Translate } from '../i18n/fill';
import type { Msg } from '../i18n/messages';

type Reading = { freq: number; at: number };
const HOLD_MS = 1500; // 소리가 끊겨도 잠깐 결과를 남겨둠
const REF_SECONDS = 3; // 기준음 길이 (끝나면 마이크를 다시 켬)
const OCTAVE_AFTER = 4; // 크로매틱: 옥타브가 이만큼 이어서 다르면 진짜 옥타브를 바꿔 친 것 (약 0.4초)

export function TunerScreen({ active }: { active: boolean }) {
  const [cfg, setCfg] = useState<TunerSettings>(DEFAULT_TUNER);
  const [loaded, setLoaded] = useState(false);
  const [reading, setReading] = useState<Reading | null>(null);
  const [poly, setPoly] = useState<(PolyString & { at: number })[]>([]);
  const { showDialog, dialogView } = useDialog();
  const refPlayer = useAudioPlayer(null, KEEP_ALIVE);
  const { t } = useI18n();
  const { host: rigHost, phase: rigPhase, route: rigRoute } = useRig();

  const chromatic = cfg.kind === 'chromatic';
  const tuning = chromatic ? undefined : findTuning(cfg.instrument, cfg.tuningId);
  const midis = tuning ? tuningMidis(tuning) : [];
  const mode: TunerMode = tuning ? cfg.mode : 'single';

  useEffect(() => {
    loadSetting(TOOL_KEYS.tuner, parseTuner).then((c) => { setCfg(c); setLoaded(true); });
  }, []);
  useEffect(() => {
    if (loaded) saveSetting(TOOL_KEYS.tuner, cfg).catch(() => {});
  }, [cfg, loaded]);

  // ── 마이크 소리 분석 ──
  const ring = useRef(createRing(48000 * 2));
  const smoother = useRef(createPitchSmoother());
  const lastRun = useRef(0);
  const [level, setLevel] = useState(0);
  const levelAt = useRef(0);
  // 분석에 필요한 최신 설정을 콜백 안에서 읽기 위해 ref에 담아 둠
  const live = useRef({ mode, midis, a4: cfg.a4 });
  useEffect(() => { live.current = { mode, midis, a4: cfg.a4 }; });

  const onSamples = useCallback((samples: Float32Array, sr: number) => {
    ring.current.push(samples);
    const now = Date.now();
    if (now - levelAt.current > 150) { // 입력 소리 막대 (너무 자주 바꾸면 화면이 버벅여서 0.15초마다)
      levelAt.current = now;
      setLevel(rms(samples));
    }
    const { mode: m, midis: ms, a4 } = live.current;
    if (now - lastRun.current < (m === 'poly' ? 300 : 90)) return;
    lastRun.current = now;
    if (m === 'single') {
      const n = noteSamples(sr);
      const raw = ring.current.latest(n);
      if (raw.length < n) return;
      // 안정화: 한 번 튀는 값·옥타브 실수는 거르고, 최근 몇 개의 가운데 값을 보여줌
      const f = smoother.current.push(detectNote(raw, sr), now, ms.length ? undefined : OCTAVE_AFTER);
      if (f === null) {
        // 조용해진 지 잠깐 지나면 화면을 비움
        setReading((prev) => (prev && now - prev.at > HOLD_MS ? null : prev));
        return;
      }
      setReading({ freq: f, at: now });
    } else {
      const factor = Math.max(1, Math.round(sr / 12000));
      const n = 16384;
      const raw = ring.current.latest(n * factor);
      if (raw.length < n * factor) return;
      const res = analyzePoly(decimate(raw, factor), sr / factor, ms.map((x) => midiToFreq(x, a4)));
      setPoly((prev) => res.map((p, i) => (p.cents !== null ? { ...p, at: now } : prev[i] && now - prev[i].at < HOLD_MS * 1.5 ? prev[i] : { ...p, at: now })));
    }
  }, []);

  // 폰은 마이크를 한 곳에서만 쓸 수 있음 → 🎸 Rig가 켜져 있으면 Rig가 받은 생소리를 나눠 들어서 Rig 소리가 안 멈춤.
  // 나눠 들을 수 없을 때(Rig 꺼짐)만 마이크를 직접 켜고, 그동안 Rig는 쉼
  const rigWasOn = useRef(false); // 듣기 시작할 때 Rig가 켜져 있었는지
  const source = useCallback(async (deliver: MicListener) => {
    await rigHost.release('tuner', 300);
    const off = await rigHost.tap(deliver);
    if (!off) await rigHost.hold('tuner');
    rigWasOn.current = rigHost.getState().phase === 'on';
    return off;
  }, [rigHost]);
  const { listening, start: startMic, stop: stopMic, input, shared } = useMic(onSamples, source);
  const inputName = (shared ? rigRoute?.input.name : input?.name) || '🎤';

  // 기준음이 끝나면 마이크를 다시 켜기 위한 타이머
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelResume = () => {
    if (resumeTimer.current) clearTimeout(resumeTimer.current);
    resumeTimer.current = null;
  };
  useEffect(() => cancelResume, []);

  // 튜너가 마이크를 직접 쓰느라 🎸 Rig를 쉬게 했으면 다시 켬
  const giveBack = useCallback(() => { rigHost.release('tuner', 300); }, [rigHost]);

  // 다른 탭으로 가면 마이크를 끔 (배터리·개인정보)
  useEffect(() => {
    if (active) return;
    cancelResume();
    if (listening) stopMic();
    giveBack();
  }, [active, listening, stopMic, giveBack]);

  const beginNo = useRef(0);
  const beginListening = async () => {
    ring.current.clear();
    smoother.current.reset();
    setLevel(0);
    const no = ++beginNo.current;
    const r = await startMic();
    if (r !== 'ok' && no === beginNo.current) giveBack();
    return r;
  };

  // 다른 앱으로 가면 튜너 마이크를 끄고(그동안 🎸 Rig 소리는 다시 남), 돌아오면 다시 들음
  const begin = useRef(beginListening);
  useEffect(() => { begin.current = beginListening; });
  // 듣는 중에 🎸 Rig를 켜거나 끄면 듣는 곳(Rig / 마이크)을 바꿔서 다시 들음
  useEffect(() => {
    if (Platform.OS === 'web' || !listening || rigPhase === 'starting' || (rigPhase === 'on') === rigWasOn.current) return;
    rigWasOn.current = rigPhase === 'on';
    stopMic();
    begin.current();
  }, [listening, rigPhase, stopMic]);
  const again = useRef(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background' && (listening || resumeTimer.current)) {
        again.current = true;
        cancelResume();
        stopMic();
        rigHost.release('tuner');
      }
      if (st === 'active' && again.current) {
        again.current = false;
        rigHost.setAway(false).then(() => begin.current()); // Rig가 쉬고 있었으면 먼저 깨움
      }
    });
    return () => sub.remove();
  }, [listening, stopMic, rigHost]);

  const toggleMic = async () => {
    const resuming = !!resumeTimer.current;
    cancelResume();
    if (listening || resuming) { stopMic(); giveBack(); return; }
    const r = await beginListening();
    if (r === 'denied') showDialog(t('마이크 권한이 필요해요'), t(ON_MAC ? '시스템 설정 > 개인정보 보호 및 보안 > 마이크에서 이 앱을 허용해 주세요.' : '설정에서 이 앱의 마이크를 허용해 주세요.'));
    else if (r === 'error') showDialog(t('마이크를 켜지 못했어요'), t('다른 앱이 마이크를 쓰고 있지 않은지 확인해 주세요.'));
  };

  const playRef = async (midi: number) => {
    try {
      const wasListening = listening || !!resumeTimer.current;
      cancelResume();
      if (listening) {
        stopMic(); // 기준음이 마이크로 다시 들어가지 않게
        await new Promise((r) => setTimeout(r, 250)); // 마이크가 완전히 꺼질 때까지 잠깐 기다림
      }
      await setMode(PLAY_MODE).catch(() => {});
      const sr = 44100;
      refPlayer.replace({ uri: writeTempWav('ref-tone', synthRef(cfg.tone, midiToFreq(midi, cfg.a4), sr, REF_SECONDS), sr) });
      refPlayer.play();
      // 듣던 중이었으면 기준음이 끝난 뒤 마이크를 다시 켬
      if (wasListening && active) {
        resumeTimer.current = setTimeout(() => {
          resumeTimer.current = null;
          beginListening();
        }, REF_SECONDS * 1000 + 200);
      }
    } catch {
      showDialog(t('기준음을 재생하지 못했어요'));
    }
  };

  const update = (p: Partial<TunerSettings>) => {
    setCfg((c) => {
      const next = { ...c, ...p };
      if (p.instrument && p.instrument !== c.instrument) next.tuningId = tuningsFor(p.instrument)[0]?.id ?? 'std';
      return next;
    });
    setPoly([]);
    setReading(null);
    smoother.current.reset();
  };

  // ── 화면에 보여줄 값 계산 ──
  const fresh = listening ? reading : null;
  let big = '—';
  let bigSub = listening ? t('소리를 내 보세요 🎵') : t('아래 🎤 버튼을 눌러 시작');
  let cents: number | null = null;
  let targetIdx = -1;
  let nowMidi: number | null = null; // 크로매틱: 지금 울리는 음
  if (fresh) {
    if (tuning && midis.length) {
      targetIdx = closestString(midis, freqToMidi(fresh.freq, cfg.a4));
      const target = midis[targetIdx];
      cents = centsBetween(fresh.freq, midiToFreq(target, cfg.a4));
      big = noteName(target, tuning.flats);
      bigSub = `${t('{n}번 줄', { n: midis.length - targetIdx })} (${noteLabel(target, tuning.flats)} · ${t(solfege(target))}) — ${fresh.freq.toFixed(1)}Hz`;
    } else {
      const n = nearestNote(fresh.freq, cfg.a4);
      cents = n.cents;
      nowMidi = n.midi;
      big = noteName(n.midi);
      // 검은 건반은 이름이 둘 (C# = D♭): 관악기·바이올린은 ♭으로 읽는 일이 많아 같이 보여 줌
      const flat = noteName(n.midi, true);
      bigSub = `${flat === big ? '' : `${flat} · `}${t(solfege(n.midi))} · ${t('{n}옥타브', { n: octaveOf(n.midi) })} — ${fresh.freq.toFixed(1)}Hz`;
    }
  }

  return (
    <View style={{ flex: 1 }}>
      <ScreenScroll title={`🎸 ${t('튜너')}`} sub={chromatic ? t('악기든 노래든 한 음만 내면 찾아 줘요') : t('줄을 하나씩 맞추거나, 한 번에 촤랑~ 쳐서 맞춰요')}>
        <CrayonBox style={gap} shadow={colors.sky}>
          <OptionChips options={[{ id: 'chromatic', label: `🎼 ${t('크로매틱')}` }, { id: 'strings', label: `🎸 ${t('줄 맞추기')}` }] as const}
            value={cfg.kind} onChange={(v) => update({ kind: v })} label={t('튜너 종류')} wrap />
          {tuning && (
            <>
              <Label>{t('악기')}</Label>
              <OptionChips options={INSTRUMENTS.map((o) => ({ id: o.id, label: t(o.label) }))} value={cfg.instrument}
                onChange={(v) => update({ instrument: v })} label={t('악기')} />
              <Label>{t('튜닝')}</Label>
              <OptionChips options={tuningsFor(cfg.instrument).map((x) => ({ id: x.id, label: t(x.name) }))} value={tuning.id}
                onChange={(v) => update({ tuningId: v })} label={t('튜닝')} />
              {!!tuning.tip && <CText style={s.tip}>💡 {t(tuning.tip)}</CText>}
              <Label>{t('방식')}</Label>
              <OptionChips options={[{ id: 'single', label: `🎯 ${t('한 줄씩 (정확)')}` }, { id: 'poly', label: `🌈 ${t('한 번에 (폴리)')}` }] as const}
                value={mode} onChange={(v) => update({ mode: v })} label={t('튜닝 방식')} />
            </>
          )}
          <View style={s.row}>
            <CText style={s.a4}>{t('기준음 A4 = {hz}Hz', { hz: cfg.a4 })}</CText>
            <CButton small label="-1" color={colors.card} onPress={() => update({ a4: clampA4(cfg.a4 - 1) })} accessibilityLabel={t('기준음 1헤르츠 내리기')} />
            <CButton small label="+1" color={colors.card} onPress={() => update({ a4: clampA4(cfg.a4 + 1) })} accessibilityLabel={t('기준음 1헤르츠 올리기')} />
          </View>
        </CrayonBox>

        <CrayonBox style={gap} shadow={colors.yellow} shape={1}>
          {mode === 'single' ? (
            <View style={{ alignItems: 'center' }}>
              <CText bold style={[s.big, cents !== null && { color: tuneColor(cents) }]} accessibilityLiveRegion="polite">{big}</CText>
              <CText style={s.bigSub}>{bigSub}</CText>
              <Meter cents={cents} t={t} />
              <CText bold style={[s.say, cents !== null && { color: tuneColor(cents) }]}>{cents === null ? ' ' : advice(cents, t, chromatic)}</CText>
              {chromatic && <NoteStrip midi={nowMidi} color={cents === null ? undefined : tuneColor(cents)} />}
            </View>
          ) : (
            <View>
              <CText style={s.tip}>{t('모든 줄을 한 번에 촤랑~ 치고 1초쯤 울리게 두세요. 줄마다 결과가 나와요.')}</CText>
              {midis.map((m, i) => {
                const p = poly[i];
                const c = p && p.cents !== null ? p.cents : null;
                return (
                  <View key={i} style={s.polyRow} accessibilityLabel={`${t('{n}번 줄', { n: midis.length - i })} ${noteLabel(m, tuning?.flats)} ${c === null ? t('안 들림') : advice(c, t)}`}>
                    <CText bold style={s.polyName}>{noteLabel(m, tuning?.flats)}</CText>
                    <View style={{ flex: 1 }}><Meter cents={c} small t={t} /></View>
                    <CText bold style={[s.polyCents, c !== null && { color: tuneColor(c) }]}>
                      {c === null ? '–' : p.far ? t('많이!') : `${c > 0 ? '+' : ''}${Math.round(c)}`}
                    </CText>
                  </View>
                );
              })}
              <CText style={[s.tip, { marginTop: 6 }]}>※ {t('높은 줄(B·E)은 낮은 줄 소리와 겹쳐 가끔 틀릴 수 있어요. 마무리는 ‘한 줄씩’으로!')}</CText>
            </View>
          )}
          {listening && (
            <View style={s.inputRow} accessible accessibilityLabel={`${t('입력: {name}', { name: inputName })}, ${t('입력 소리')} ${Math.round(levelBar(level) * 100)}%`}>
              <CText style={s.inputName} numberOfLines={1}>🎙️ {t('입력: {name}', { name: inputName })}</CText>
              <View style={s.levelBox}>
                <View style={[s.levelFill, { width: `${Math.round(levelBar(level) * 100)}%` }]} />
              </View>
            </View>
          )}
          {listening && Platform.OS === 'web' && <CText style={s.tip}>{t('입력·출력 장치는 ⚙️ 설정에서 바꿀 수 있어요.')}</CText>}
          <CButton label={listening ? `■ ${t('그만 듣기')}` : `🎤 ${t('듣기 시작')}`} color={listening ? colors.pink : colors.green}
            onPress={toggleMic} style={{ marginTop: 12 }} />
          <CText style={[s.tip, { marginTop: 8 }]}>🔌 {t('오디오 인터페이스는 🎤 누르기 전에 꽂아 두면 그쪽 소리로 들어요. 악기를 2번 입력에 꽂아도 알아서 찾아요.')}</CText>
        </CrayonBox>

        {tuning && (
          <CrayonBox style={gap} shadow={colors.pink} shape={2}>
            <Label>{t('줄을 누르면 기준음이 나와요 (귀로 맞추기)')}</Label>
            <OptionChips options={TONE_OPTIONS.map((o) => ({ id: o.id, label: t(o.label) }))} value={cfg.tone}
              onChange={(v) => update({ tone: v })} label={t('기준음 소리')} />
            <View style={s.strings}>
              {midis.map((m, i) => (
                <Pressable key={i} onPress={() => playRef(m)} accessibilityRole="button"
                  accessibilityLabel={t('{n}번 줄 {note} 기준음 듣기', { n: midis.length - i, note: noteLabel(m, tuning.flats) })}
                  style={({ pressed }) => [s.string, wobbly(i), targetIdx === i && { backgroundColor: colors.yellow }, pressed && { transform: [{ scale: 0.92 }] }]}>
                  <CText style={s.stringNo}>{t('{n}번', { n: midis.length - i })}</CText>
                  <CText bold style={{ fontSize: 22 }}>{noteName(m, tuning.flats)}</CText>
                  <CText style={s.stringNo}>{t(solfege(m))}</CText>
                </Pressable>
              ))}
            </View>
            <CText style={s.tip}>{t('왼쪽이 가장 굵은 줄이에요. 낮은 줄은 폰 스피커로는 작게 들려서, 이어폰을 끼면 더 잘 들려요.')}</CText>
          </CrayonBox>
        )}
        {chromatic && (
          <CrayonBox style={gap} shadow={colors.pink} shape={2}>
            <Label>{t('음을 누르면 기준음이 나와요 (귀로 맞추기)')}</Label>
            <OptionChips options={TONE_OPTIONS.map((o) => ({ id: o.id, label: t(o.label) }))} value={cfg.tone}
              onChange={(v) => update({ tone: v })} label={t('기준음 소리')} />
            <Label>{t('기준음 옥타브')}</Label>
            <OptionChips options={REF_OCTAVES.map((o) => ({ id: o, label: String(o) }))} value={cfg.octave}
              onChange={(v) => update({ octave: v })} label={t('기준음 옥타브')} />
            <View style={s.keys}>
              {TWELVE.map((i) => {
                const m = (cfg.octave + 1) * 12 + i;
                return (
                  <View key={i} style={s.keyCell}>
                    <Pressable onPress={() => playRef(m)} accessibilityRole="button" accessibilityLabel={t('{note} 기준음 듣기', { note: noteLabel(m) })}
                      style={({ pressed }) => [s.string, s.key, wobbly(i), nowMidi === m && { backgroundColor: colors.yellow }, pressed && { transform: [{ scale: 0.92 }] }]}>
                      <CText bold style={{ fontSize: 22 }}>{noteName(m)}</CText>
                      <CText style={s.stringNo}>{t(solfege(m))}</CText>
                    </Pressable>
                  </View>
                );
              })}
            </View>
            {cfg.octave <= 3 && <CText style={s.tip}>{t('낮은 음은 폰 스피커로는 작게 들려서, 이어폰을 끼면 더 잘 들려요.')}</CText>}
          </CrayonBox>
        )}
      </ScreenScroll>
      {dialogView}
    </View>
  );
}

// 기준음 음색 고르기 (설정에 저장됨)
const TONE_OPTIONS: { id: RefTone; label: Msg }[] = [
  { id: 'pluck', label: msg('🎸 줄 튕기기') },
  { id: 'organ', label: msg('🎹 오르간') },
  { id: 'violin', label: msg('🎻 바이올린') },
  { id: 'bass', label: msg('🎻 더블베이스') },
];

const tuneColor = (c: number) => (Math.abs(c) <= IN_TUNE_CENTS ? '#2E9E44' : Math.abs(c) <= 15 ? '#C98A00' : colors.red);

function advice(c: number, t: Translate, anyInstrument = false) {
  if (Math.abs(c) <= IN_TUNE_CENTS) return t('딱 맞아요! 🎯');
  // 크로매틱: 관악기·노래는 줄이 없으니 "풀어요/조여요" 대신 "내려요/올려요"
  if (anyInstrument) return c > 0 ? t('{n}센트 높아요 ↓ 조금 내려요', { n: Math.round(c) }) : t('{n}센트 낮아요 ↑ 조금 올려요', { n: Math.round(-c) });
  if (c >= 100) return t('반음 넘게 높아요 ({n}반음) ↓ 줄을 풀어요', { n: Math.round(c / 100) });
  if (c <= -100) return t('반음 넘게 낮아요 ({n}반음) ↑ 줄을 조여요', { n: Math.round(-c / 100) });
  return c > 0 ? t('{n}센트 높아요 ↓ 살짝 풀어요', { n: Math.round(c) }) : t('{n}센트 낮아요 ↑ 살짝 조여요', { n: Math.round(-c) });
}

const TWELVE = Array.from({ length: 12 }, (_, i) => i); // 도 ~ 시
const TICKS = [10, 20, 30, 40, 60, 70, 80, 90]; // 10센트마다 눈금 (가운데 50은 따로)

/** 열두 음 중 지금 음에 불이 들어옴 (화면 읽기는 위의 큰 글자가 대신함) */
function NoteStrip({ midi, color }: { midi: number | null; color?: string }) {
  return (
    <View style={s.strip} aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {TWELVE.map((i) => {
        const on = midi !== null && midi % 12 === i;
        const black = noteName(i).length > 1;
        return (
          <View key={i} style={[s.stripCell, black && s.stripBlack, on && { backgroundColor: color, borderColor: colors.ink }]}>
            <CText bold={on} style={[s.stripText, on && { color: '#fff' }]} numberOfLines={1} maxFontSizeMultiplier={1}>{noteName(i)}</CText>
          </View>
        );
      })}
    </View>
  );
}

/** -50 ~ +50센트 바늘 */
function Meter({ cents, small, t }: { cents: number | null; small?: boolean; t: Translate }) {
  const pos = cents === null ? null : 50 + Math.max(-50, Math.min(50, cents));
  return (
    <View style={[s.meter, small && s.meterSmall]}>
      <View style={s.okZone} />
      {!small && TICKS.map((x) => <View key={x} style={[s.tick, { left: `${x}%` }]} />)}
      <View style={s.center} />
      {pos !== null && <View style={[s.needle, small && s.needleSmall, { left: `${pos}%`, backgroundColor: tuneColor(cents!) }]} />}
      {!small && (
        <View style={s.scale} pointerEvents="none">
          <CText style={s.scaleText}>♭ {t('낮음')}</CText>
          <CText style={s.scaleText}>{t('높음')} ♯</CText>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  a4: { fontSize: 17, color: colors.inkSoft, flex: 1 },
  tip: { fontSize: 16, color: colors.inkSoft, marginBottom: 6, lineHeight: 20 },
  big: { fontSize: 96, lineHeight: 104 },
  bigSub: { fontSize: 17, color: colors.inkSoft, marginBottom: 10, textAlign: 'center' },
  say: { fontSize: 22, marginTop: 10, textAlign: 'center' },
  meter: { width: '100%', height: 46, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 14, backgroundColor: '#fff', overflow: 'hidden' },
  meterSmall: { height: 22, borderWidth: 2, borderRadius: 8 },
  okZone: { position: 'absolute', left: `${50 - IN_TUNE_CENTS}%`, width: `${IN_TUNE_CENTS * 2}%`, top: 0, bottom: 0, backgroundColor: '#C1F2B0' },
  tick: { position: 'absolute', width: 2, marginLeft: -1, top: 0, height: 9, backgroundColor: colors.inkSoft },
  center: { position: 'absolute', left: '50%', width: 2, marginLeft: -1, top: 0, bottom: 0, backgroundColor: colors.ink },
  needle: { position: 'absolute', width: 8, marginLeft: -4, top: 3, bottom: 3, borderRadius: 4, borderWidth: 1.5, borderColor: colors.ink },
  needleSmall: { width: 6, marginLeft: -3, top: 2, bottom: 2 },
  scale: { ...StyleSheet.absoluteFill, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', paddingHorizontal: 6 },
  scaleText: { fontSize: 13, color: colors.inkSoft },
  polyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 4 },
  polyName: { width: 44, fontSize: 19 },
  polyCents: { width: 48, textAlign: 'right', fontSize: 18 },
  strings: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginVertical: 6 },
  string: { minWidth: 52, alignItems: 'center', paddingVertical: 4, paddingHorizontal: 6, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.card },
  stringNo: { fontSize: 13, color: colors.inkSoft, lineHeight: 15 },
  strip: { flexDirection: 'row', width: '100%', gap: 2, marginTop: 12 },
  stripCell: { flex: 1, height: 34, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#EFE6D8', borderRadius: 7, backgroundColor: '#fff' },
  stripBlack: { backgroundColor: '#EFE6D8' },
  stripText: { fontSize: 15, lineHeight: 19, color: colors.inkSoft },
  keys: { flexDirection: 'row', flexWrap: 'wrap', marginVertical: 6, marginHorizontal: -3 },
  keyCell: { width: `${100 / 6}%`, padding: 3 }, // 한 줄에 6개씩 두 줄
  key: { minWidth: 0, minHeight: 50, paddingHorizontal: 2, justifyContent: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 12 },
  inputName: { fontSize: 15, color: colors.inkSoft, flexShrink: 1, maxWidth: '60%' },
  levelBox: { flex: 1, height: 14, borderWidth: 2, borderColor: colors.ink, borderRadius: 7, backgroundColor: '#fff', overflow: 'hidden' },
  levelFill: { height: '100%', backgroundColor: colors.green },
});
