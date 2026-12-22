import { useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo, AppState, FlatList, Platform, StyleSheet, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus, requestRecordingPermissionsAsync, setAudioModeAsync } from 'expo-audio';
import { Goal, renameGoal } from '../goals';
import { loadCountIn, loadGoals, loadSetting, saveCountIn, saveGoals, saveSetting } from '../storage';
import {
  addPractice, currentStreak, dayKey, firstRecordingFor, previousRecordingFor, parsePracticeLog, parseReminder, parseTimer, practiceDays,
  PRACTICE_LOG_KEY, REMINDER_KEY, sessionSeconds, TIMER_KEY, DEFAULT_REMINDER, type PracticeLog, type Reminder, type RunningTimer,
} from '../practice';
import { askReminderPermission, syncReminders } from '../reminders';
import { SHARING_ENABLED } from '../features';
import { RecordSheet } from '../components/RecordSheet';
import { CompareSheet, type ComparePair } from '../components/CompareSheet';
import { useDialog } from '../dialog';
import { deleteRecording, keepRecording, playableUri } from '../recordingFiles';
import { CountInSettings, countInBeats, DEFAULT_COUNT_IN } from '../countIn';
import { useCountIn } from '../useCountIn';
import { CButton, CText } from '../components/crayon';
import { AccountSheet } from '../components/AccountSheet';
import { useAuth } from '../auth/AuthProvider';
import { GoalForm } from '../components/GoalForm';
import { GoalCard } from '../components/GoalCard';
import { CountInBar, CountInOverlay } from '../components/CountIn';
import { PeekingAnimals } from '../components/PeekingAnimals';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { SettingsSheet } from '../components/SettingsSheet';
import { RigSheet } from '../components/RigSheet';
import { useToneRecorder } from '../tone/useToneRecorder';
import { TONE_SUPPORTED } from '../tone/live';
import { DEFAULT_RIG, dropMissing, parseRig, RIG_KEY, type RigSettings } from '../tone/rig';
import { useLibrary } from '../library/LibraryProvider';
import { findItem } from '../library/library';

// 웹은 녹음 파일이 새로고침하면 사라져서, 서버 연결(4단계) 전까지 녹음을 막아둠.
// 녹음 모드에서도 소리가 작은 수화기 스피커가 아니라 큰 스피커로 나오게
const RECORD_MODE = { playsInSilentMode: true, allowsRecording: true, shouldRouteThroughEarpiece: false };
const PLAY_MODE = { playsInSilentMode: true, allowsRecording: false, shouldRouteThroughEarpiece: false };
// 지금 시각(밀리초). 버튼을 누를 때·타이머가 돌 때만 부름
const nowMs = () => Date.now();

/** 목표 탭: 목표 선언 → 카운트인 후 녹음 → 듣기 → 도장 */
export function GoalsScreen({ active, onShowOnboarding }: { active: boolean; onShowOnboarding: () => void }) {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [countIn, setCountIn] = useState<CountInSettings>(DEFAULT_COUNT_IN);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [lastStamped, setLastStamped] = useState<string | null>(null);
  const { showDialog, dialogView } = useDialog();
  const auth = useAuth();
  const [accountOpen, setAccountOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { t, lang } = useI18n();
  // 연습 기록: 날짜별 연습 시간, 돌고 있는 ⏱ 타이머, 알림 설정
  const [log, setLog] = useState<PracticeLog>({});
  const [timer, setTimer] = useState<RunningTimer | null>(null);
  const [now, setNow] = useState(nowMs);
  const [reminder, setReminder] = useState<Reminder>(DEFAULT_REMINDER);
  const [recordOpen, setRecordOpen] = useState(false);
  const [comparePair, setComparePair] = useState<ComparePair | null>(null);

  // 🎸 Rig(NAM·IR·입력): 켜져 있으면 Rig 소리로 녹음 (아이폰·아이패드·웹, 안드로이드는 아직)
  const [rigSaved, setRig] = useState<RigSettings>(DEFAULT_RIG);
  const [rigOpen, setRigOpen] = useState(false);
  const library = useLibrary();
  // 보관함에서 지운 NAM·IR은 Rig에서도 빼고 씀
  const rig = useMemo(
    () => (library.ready ? dropMissing(rigSaved, (id) => !!findItem(library.lib, id)) : rigSaved),
    [rigSaved, library.ready, library.lib],
  );
  const recorder = useToneRecorder(rig);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [countingId, setCountingId] = useState<string | null>(null);
  const metronome = useCountIn(countIn);
  // 재생기: 하나만 두고 듣고 싶은 녹음으로 바꿔 끼움.
  const player = useAudioPlayer();
  const status = useAudioPlayerStatus(player);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rate, setRate] = useState(1);

  // 앱을 켤 때 저장된 목표·메트로놈 설정 불러오기
  useEffect(() => {
    Promise.all([
      loadGoals(), loadCountIn(), loadSetting(PRACTICE_LOG_KEY, parsePracticeLog), loadSetting(TIMER_KEY, parseTimer), loadSetting(REMINDER_KEY, parseReminder),
      loadSetting(RIG_KEY, parseRig),
    ]).then(([g, c, l, tm, r, tn]) => {
      setGoals(g); setCountIn(c); setLog(l); setReminder(r); setRig(tn);
      setTimer(tm && g.some((x) => x.id === tm.goalId) ? tm : null); // 앱을 껐다 켜도 타이머는 계속 (시작 시각을 저장해 둠)
      setLoaded(true);
    });
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduceMotion);
    return () => sub.remove();
  }, []);
  // 바뀔 때마다 자동 저장 (불러오기 전에 빈 목록으로 덮어쓰지 않도록 loaded 확인)
  useEffect(() => {
    if (loaded) saveGoals(goals).catch(() => showDialog(t('저장에 실패했어요'), t('기기 저장 공간을 확인해 주세요.')));
  }, [goals, loaded, showDialog, t]);
  useEffect(() => {
    if (loaded) saveCountIn(countIn).catch(() => {});
  }, [countIn, loaded]);
  useEffect(() => {
    if (loaded) saveSetting(PRACTICE_LOG_KEY, log).catch(() => {});
  }, [log, loaded]);
  useEffect(() => {
    if (loaded) saveSetting(TIMER_KEY, timer).catch(() => {});
  }, [timer, loaded]);
  useEffect(() => {
    if (loaded) saveSetting(REMINDER_KEY, reminder).catch(() => {});
  }, [reminder, loaded]);
  useEffect(() => {
    if (loaded) saveSetting(RIG_KEY, rig).catch(() => {});
  }, [rig, loaded]);
  // 타이머가 도는 동안 1초마다 화면 갱신 (시간 자체는 시작 시각으로 계산해서, 앱이 잠깐 꺼져도 정확함)
  useEffect(() => {
    if (!timer) return;
    const id = setInterval(() => setNow(nowMs()), 1000);
    return () => clearInterval(id);
  }, [timer]);
  // 앱으로 돌아오면 '오늘' 날짜를 새로 (자정이 지났을 수 있음 → 연속 기록·알림 다시 계산)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') setNow(nowMs()); });
    return () => sub.remove();
  }, []);

  const today = dayKey(new Date(now));
  const days = useMemo(() => practiceDays(goals, log), [goals, log]);
  const streak = currentStreak(days, today);
  const practicedToday = days.has(today);
  const openToday = goals.filter((g) => g.date === today && !g.done).length;
  // ⏰ 알림 다시 예약: 목표·기록·알림 설정·언어가 바뀌면 (잠깐 기다렸다가 한 번만)
  useEffect(() => {
    if (!loaded) return;
    const id = setTimeout(() => { syncReminders(reminder, practicedToday, openToday, t); }, 800);
    return () => clearTimeout(id);
  }, [loaded, reminder, practicedToday, openToday, t]);

  const changeReminder = async (next: Reminder) => {
    if (next.on && !reminder.on && !(await askReminderPermission())) {
      return showDialog(t('알림 권한이 필요해요'), t('설정 > 알림에서 이 앱의 알림을 허용해 주세요.'));
    }
    setReminder(next);
  };

  // ⏱ 연습 타이머: 한 번에 하나만. 멈추면 목표의 연습 시간과 그날 기록에 더함
  const stopTimer = () => {
    if (!timer) return;
    const sec = sessionSeconds(timer.startedAt, nowMs());
    setGoals((prev) => prev.map((g) => (g.id === timer.goalId ? { ...g, practiceSec: (g.practiceSec ?? 0) + sec } : g)));
    setLog((prev) => addPractice(prev, dayKey(new Date(timer.startedAt)), sec));
    setTimer(null);
  };
  const onTimerPress = (goal: Goal) => {
    const same = timer?.goalId === goal.id;
    stopTimer();
    if (!same) { const t0 = nowMs(); setNow(t0); setTimer({ goalId: goal.id, startedAt: t0 }); }
  };
  const openCompare = (goal: Goal) => {
    const first = firstRecordingFor(goals, goal);
    if (!first) return;
    stopListening();
    setComparePair({ first, previous: previousRecordingFor(goals, goal), now: goal });
  };

  const setRecording = (id: string, uri: string) => {
    const oldUri = goals.find((g) => g.id === id)?.recordingUri;
    setGoals((prev) => prev.map((g) => (g.id === id ? { ...g, recordingUri: uri } : g)));
    if (oldUri !== uri) deleteRecording(oldUri); // 다시 녹음했으면 이전 파일 정리
  };

  const stopListening = () => { player.pause(); setSelectedId(null); };

  // 녹음: 마이크 준비 → 카운트인(4/8박) → 녹음 시작
  const startRecording = async (goal: Goal) => {
    if (recordingId || metronome.counting) return showDialog(t('이미 다른 녹음을 하고 있어요'));
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return showDialog(t('마이크 권한이 필요해요'), t('설정 > 앱 > 마이크에서 허용해 주세요.'));
    try {
      stopListening();
      await setAudioModeAsync(RECORD_MODE);
      await recorder.prepare(); // 미리 준비해 둬야 마지막 박 직후 바로 녹음됨
      setCountingId(goal.id);
      metronome.start(countIn, () => {
        recorder.record();
        setCountingId(null);
        setRecordingId(goal.id);
      });
    } catch {
      metronome.stop();
      recorder.release();
      setCountingId(null);
      showDialog(t('녹음을 시작하지 못했어요'), t('잠시 후 다시 시도해 주세요.'));
    }
  };

  const cancelCountIn = () => {
    metronome.cancel();
    if (countingId) recorder.release(); // 톤 녹음 준비로 켜 둔 마이크 끄기
    setCountingId(null);
    setAudioModeAsync(PLAY_MODE).catch(() => {});
  };

  const stopRecording = async () => {
    const id = recordingId;
    setRecordingId(null);
    metronome.stop(); // 녹음 중 메트로놈 끄기
    try {
      const { uri, clipped, interrupted } = await recorder.stop();
      await setAudioModeAsync(PLAY_MODE);
      if (id && uri) setRecording(id, await keepRecording(uri, id));
      if (interrupted) showDialog(t('녹음이 중간에 끊겼어요'), t('다른 앱(예: 다른 앰프·음악 앱)이 마이크나 소리를 가져가면 녹음이 멈춰요. 다른 앱을 완전히 끄고 다시 녹음해 주세요.'));
      else if (clipped) showDialog(t('녹음 소리가 너무 컸어요'), t('찢어진 소리가 섞였을 수 있어요. 🎸 Rig에서 입력 크기나 음량을 낮춰 주세요.'));
    } catch {
      showDialog(t('녹음을 저장하지 못했어요'));
    }
  };

  const onRecordPress = (goal: Goal) => {
    if (countingId === goal.id) return cancelCountIn();
    if (recordingId === goal.id) return stopRecording();
    if (!goal.recordingUri) return startRecording(goal);
    showDialog(t('다시 녹음할까요?'), t('이전 녹음은 새 녹음으로 바뀌어요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('다시 녹음'), onPress: () => startRecording(goal) },
    ]);
  };

  const previewCountIn = async () => {
    if (metronome.counting) return cancelCountIn();
    await setAudioModeAsync(PLAY_MODE).catch(() => {});
    metronome.start(countIn);
  };

  // 듣기
  const select = async (goal: Goal) => {
    if (!goal.recordingUri) return;
    let uri: string;
    try {
      uri = await playableUri(goal.recordingUri); // 웹·윈도우: 저장소에서 꺼내 옴
    } catch {
      return showDialog(t('녹음을 찾을 수 없어요'), t('다시 녹음해 주세요.'));
    }
    player.replace({ uri });
    player.setPlaybackRate(rate, 'high'); // 'high': 속도를 바꿔도 음 높이는 그대로
    setSelectedId(goal.id);
    player.play();
  };
  const playToggle = () => {
    if (status.playing) return player.pause();
    if (status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05)) player.seekTo(0);
    player.play();
  };
  const skip = (sec: number) => {
    const max = status.duration > 0 ? status.duration : Infinity;
    player.seekTo(Math.max(0, Math.min(max, status.currentTime + sec)));
  };
  const changeRate = (r: number) => { setRate(r); player.setPlaybackRate(r, 'high'); };

  const addGoal = (g: Goal) => setGoals((prev) => [g, ...prev]);
  const rename = (id: string, title: string) => setGoals((prev) => renameGoal(prev, id, title));
  const toggle = (id: string) => {
    const g = goals.find((x) => x.id === id);
    setLastStamped(g && !g.done ? id : null); // 도장을 새로 찍을 때만 쾅! 애니메이션
    setGoals((prev) => prev.map((x) => {
      if (x.id !== id) return x;
      if (x.done) { const { doneAt: _drop, ...rest } = x; return { ...rest, done: false }; }
      return { ...x, done: true, doneAt: dayKey(new Date()) }; // 도장 받은 날 = 연습한 날 (🔥 연속 기록)
    }));
  };
  const remove = (id: string) => {
    if (recordingId === id || countingId === id) return showDialog(t('녹음 중에는 지울 수 없어요'), t('먼저 녹음을 멈춰 주세요.'));
    showDialog(t('이 목표를 지울까요?'), t('녹음도 함께 지워져요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('지우기'), style: 'destructive', onPress: () => {
        if (selectedId === id) stopListening();
        if (timer?.goalId === id) stopTimer(); // 연습한 시간은 기록에 남김
        deleteRecording(goals.find((g) => g.id === id)?.recordingUri);
        setGoals((prev) => prev.filter((g) => g.id !== id));
      } },
    ]);
  };

  const busy = !!recordingId || !!countingId;
  const doneCount = goals.filter((g) => g.done).length;

  return (
    <View style={{ flex: 1 }}>
        <View style={s.inner}>
          <FlatList
            data={goals}
            keyExtractor={(g) => g.id}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
            extraData={[lang, timer, now, auth.profile, auth.email, recordingId, countingId, selectedId, status.playing, status.currentTime, rate, recorder.durationMillis, lastStamped, reduceMotion]}
            ListHeaderComponent={
              <View>
                <View style={s.topRow}>
                  <CButton small label={streak > 0 ? `🔥 ${t('{n}일 연속', { n: streak })}` : `📅 ${t('연습 기록')}`}
                    accessibilityLabel={t('연습 기록 보기')} onPress={() => setRecordOpen(true)} color={streak > 0 ? colors.yellow : colors.card} shape={2} />
                  {SHARING_ENABLED && <CButton small label={auth.profile ? `👤 ${auth.profile.nickname}` : auth.email ? `👤 ${t('프로필')}` : `👤 ${t('로그인')}`}
                    accessibilityLabel={t('내 계정')} onPress={() => setAccountOpen(true)} color={colors.card} />}
                  {TONE_SUPPORTED && <CButton small label={`🎸 Rig${rig.on ? ' ON' : ''}`} accessibilityLabel="Rig"
                    onPress={() => setRigOpen(true)} color={rig.on ? colors.sky : colors.card} />}
                  <CButton small label="⚙️" accessibilityLabel={t('설정')} onPress={() => setSettingsOpen(true)} color={colors.card} shape={3} />
                </View>
                <CText bold style={s.h1}>🎵 {t('오늘의 연습 목표')}</CText>
                <CText style={s.sub}>
                  {goals.length > 0 ? t('도장 {done}개 / 목표 {total}개 · 오늘도 한 걸음씩!', { done: doneCount, total: goals.length }) : t('작은 목표 하나부터 시작해 봐요!')}
                </CText>
                <GoalForm onAdd={addGoal} notify={(t) => showDialog(t)} />
                <CountInBar value={countIn} onChange={setCountIn} onPreview={previewCountIn} previewing={metronome.counting && !countingId} />
                {goals.length > 0 && <CText bold style={s.section}>📒 {t('내 목표')}</CText>}
              </View>
            }
            ListEmptyComponent={<CText style={s.empty}>{loaded ? t('아직 목표가 없어요.\n위에서 첫 목표를 선언해 보세요! 🐣') : t('불러오는 중…')}</CText>}
            renderItem={({ item, index }) => (
              <GoalCard
                goal={item} index={index} reduceMotion={reduceMotion} stampAnimate={lastStamped === item.id}
                isRec={recordingId === item.id} isCounting={countingId === item.id} recSeconds={recorder.durationMillis / 1000}
                busy={busy && recordingId !== item.id && countingId !== item.id}
                selected={selectedId === item.id}
                timerSec={timer?.goalId === item.id ? sessionSeconds(timer.startedAt, now) : null}
                compare={!firstRecordingFor(goals, item) ? 'none' : previousRecordingFor(goals, item) ? 'three' : 'first'}
                onTimer={() => onTimerPress(item)} onCompare={() => openCompare(item)}
                player={{ playing: status.playing, current: status.currentTime, duration: status.duration, rate }}
                onToggle={() => toggle(item.id)} onDelete={() => remove(item.id)} onRecord={() => onRecordPress(item)}
                onSelect={() => select(item)} onRename={(t) => rename(item.id, t)} onPlayToggle={playToggle} onSkip={skip} onRate={changeRate}
              />
            )}
          />
        </View>
        <PeekingAnimals enabled={active && !reduceMotion && !busy} />
        {metronome.counting && <CountInOverlay beat={metronome.beat} total={countInBeats(countIn)} preview={!countingId} onCancel={cancelCountIn} />}
        {dialogView}
        {SHARING_ENABLED && <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />}
        <RecordSheet visible={recordOpen} onClose={() => setRecordOpen(false)} days={days} log={log} today={today} />
        <CompareSheet pair={comparePair} onClose={() => setComparePair(null)} />
        {TONE_SUPPORTED && <RigSheet visible={rigOpen} onClose={() => setRigOpen(false)} rig={rig} onChange={setRig} busy={busy} />}
        <SettingsSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)}
          reminder={reminder} onReminderChange={changeReminder}
          onShowOnboarding={() => {
            // 창 두 개를 겹쳐 띄우면 아이폰에서 안 열려서, 설정 창이 닫힌 뒤에 안내를 띄움
            setSettingsOpen(false);
            setTimeout(onShowOnboarding, Platform.OS === 'web' ? 0 : 450);
          }} />
    </View>
  );
}

const s = StyleSheet.create({
  inner: { flex: 1, paddingHorizontal: 16, paddingTop: Platform.select({ ios: 8, android: 40, default: 24 }) },
  // alignSelf: 글자 길이만큼만 기울여야 넓은 화면에서 아래 줄과 겹치지 않음
  h1: { fontSize: 36, lineHeight: 40, transform: [{ rotate: '-1.5deg' }], marginBottom: 2, alignSelf: 'flex-start' },
  topRow: { flexDirection: 'row', justifyContent: 'flex-end', gap: 6, marginBottom: 2 },
  sub: { fontSize: 18, color: colors.inkSoft, marginBottom: 14 },
  section: { fontSize: 24, marginBottom: 8 },
  empty: { textAlign: 'center', color: colors.inkSoft, marginTop: 20, fontSize: 20, lineHeight: 26 },
});
