import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, FlatList, Platform, StyleSheet, View } from 'react-native';
import { useAudioPlayerStatus, requestRecordingPermissionsAsync } from 'expo-audio';
import { useAudioPlayer } from '../audio/player';
import { KEEP_ALIVE, PLAY_MODE, RECORD_MODE, setMode } from '../audio/session';
import { Goal, renameGoal } from '../goals';
import { applyListenVolume, useListenGain } from '../audio/listenVolume';
import {
  addToBook, champAt, champDue, EMPTY_ALBUM, fillAlbum, fillBook, INK_KEY, parseInk, parseStampAlbum, parseStampBook, rollInk, rollStamp, sectionDone, sectionOf,
  STAMP_ALBUM_KEY, STAMP_BOOK_KEY, stick, unstick, type InkChoice, type StampAlbum, type StampBook,
} from '../stamps';
import { makeBackup, mergeRecords, type Records } from '../backup';
import { chooseFriend, parsePet, PET_KEY, seePet, visitPet, type Pet } from '../pet';
import { eggOf, rollAnimal, warmthOf, type AnimalId } from '../hatch';
import { HatchShow } from '../components/Friends';
import { PetRow } from '../components/PetRow';
import { UserAvatar } from '../components/Avatar';
import { AlbumSheet } from '../components/AlbumSheet';
import { useStampParty } from '../components/StampParty';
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
import { deleteRecording, exportRecording, exportRecordings, importRecordings, keepRecording, playableUri } from '../recordingFiles';
import { exportFolder, exportName } from '../recordingExport';
import { CountInSettings, countInBeats, DEFAULT_COUNT_IN } from '../countIn';
import { useCountIn } from '../useCountIn';
import { CButton, CText } from '../components/crayon';
import { renderLockScroll } from '../components/ScrollLock';
import { AccountSheet } from '../components/AccountSheet';
import { useAuth } from '../auth/AuthProvider';
import { useShare } from '../sharing/ShareProvider';
import { deletePost, getMyPostStats, myPostForGoal, type MyPostStat } from '../sharing/api';
import { deleteGoalPost, relinkMissing, type FoundPost } from '../sharing/goalPost';
import { applyServerStats, canManageShare, goalShareState } from '../sharing/rules';
import { sharingErrorMessage } from '../sharing/errors';
import { ShareSheet } from '../components/ShareSheet';
import { GoalForm } from '../components/GoalForm';
import { GoalCard } from '../components/GoalCard';
import { GoalToneSheet } from '../components/GoalToneSheet';
import { CountInBar, CountInOverlay } from '../components/CountIn';
import { BackingBar, NO_MIX } from '../components/BackingBar';
import { cueSong, songPlays, startSong, useSongJoins, type Together } from '../player/together';
import { backingSettings } from '../player/backingStore';
import { mixIntoTake, type MixJob } from '../player/mix';
import { useKeepRate } from '../player/useKeepRate';
import { PeekingAnimals } from '../components/PeekingAnimals';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { ON_MAC } from '../mac';
import { SettingsSheet } from '../components/SettingsSheet';
import { RigSheet } from '../components/RigSheet';
import { useToneRecorder } from '../tone/useToneRecorder';
import { TONE_SUPPORTED } from '../tone/live';
import { useRig } from '../tone/RigProvider';

// 지금 시각(밀리초). 버튼을 누를 때·타이머가 돌 때만 부름
const nowMs = () => Date.now();
/** 노래와 함께 바로 녹음할 때, 막 켠 마이크가 소리를 제대로 받기까지 기다리는 시간 (안 기다리면 노래와 연주가 어긋날 수 있음) */
const SETTLE_MS = 300;

/** 목표 탭: 목표 선언 → 카운트인 후 녹음 → 듣기 → 도장 */
export function GoalsScreen({ active, onShowOnboarding }: { active: boolean; onShowOnboarding: () => void }) {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [countIn, setCountIn] = useState<CountInSettings>(DEFAULT_COUNT_IN);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [lastStamped, setLastStamped] = useState<string | null>(null);
  const [stampBook, setStampBook] = useState<StampBook>({}); // 찾은 숨은 도장 (비밀 도감)
  const [album, setAlbum] = useState<StampAlbum>(EMPTY_ALBUM); // 받은 도장 전부
  const [ink, setInk] = useState<InkChoice>('red'); // 설정에서 고른 도장 색
  const [albumOpen, setAlbumOpen] = useState(false);
  const [pet, setPet] = useState<Pet>({ seen: 0 }); // 내 비둘기와 알에서 태어난 친구들
  const [hatching, setHatching] = useState(false); // 🥚 알 깨우는 창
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
  // 1.1 나눔: 나눔 시트에 띄운 목표, 내가 나눈 글의 좋아요 수 (누구 것인지와 함께)
  const sharing = useShare();
  const [shareId, setShareId] = useState<string | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const [postStats, setPostStats] = useState<{ userId: string; stats: Record<string, MyPostStat> } | null>(null);
  const [syncTick, setSyncTick] = useState(0);

  // 🎸 Rig(NAM·IR·이펙트): 엔진과 설정은 앱 맨 위(RigProvider)에 있음
  const { phase: rigPhase, tones, tone: toneActions, rig, setRig } = useRig();
  const [toneGoalId, setToneGoalId] = useState<string | null>(null); // 🎚 톤을 고르는 중인 목표
  const linkTone = (id: string, toneId: string | null) => {
    setGoals((prev) => prev.map((g) => {
      if (g.id !== id) return g;
      const { toneId: _old, ...rest } = g;
      return toneId ? { ...rest, toneId } : rest;
    }));
    if (toneId && !rig.on) setRig({ ...rig, on: true }); // 톤을 골랐으니 녹음도 그 소리로 (Rig에서 다시 끌 수 있음)
  };
  /** 연습을 시작할 때: 연결해 둔 톤이 있으면 켬 */
  const wakeTone = (goal: Goal) => { if (TONE_SUPPORTED && goal.toneId) toneActions.wake(goal.toneId); };
  const [rigOpen, setRigOpen] = useState(false);
  const recorder = useToneRecorder();
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [countingId, setCountingId] = useState<string | null>(null);
  const [preparingId, setPreparingId] = useState<string | null>(null); // 녹음을 준비하는 중 (연결한 톤을 불러오느라 몇 초 걸릴 수 있음)
  const [mixingId, setMixingId] = useState<string | null>(null); // 🎧 녹음에 노래를 섞는 중인 목표
  const [saving, setSaving] = useState(false); // 녹음을 멈추고 저장하는 중 (정지를 두 번 눌러도 새 녹음이 시작되지 않게)
  const metronome = useCountIn(countIn);
  const together = useRef<Together | null>(null); // 🎧 녹음과 같이 튼 노래
  const songJoins = useSongJoins();
  // 재생기: 하나만 두고 듣고 싶은 녹음으로 바꿔 끼움.
  const player = useAudioPlayer(null, KEEP_ALIVE);
  const status = useAudioPlayerStatus(player);
  useListenGain(player);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [rate, setRate] = useState(1);

  // 앱을 켤 때 저장된 목표·메트로놈 설정 불러오기
  useEffect(() => {
    Promise.all([
      loadGoals(), loadCountIn(), loadSetting(PRACTICE_LOG_KEY, parsePracticeLog), loadSetting(TIMER_KEY, parseTimer), loadSetting(REMINDER_KEY, parseReminder),
      loadSetting(STAMP_BOOK_KEY, parseStampBook), loadSetting(STAMP_ALBUM_KEY, parseStampAlbum), loadSetting(PET_KEY, parsePet), loadSetting(INK_KEY, parseInk),
    ]).then(([g, c, l, tm, r, book, al, p, inkChoice]) => {
      setInk(inkChoice);
      setStampBook(fillBook(book, g)); setAlbum(fillAlbum(al, g)); setPet(visitPet(p, dayKey(new Date())));
      setGoals(g); setCountIn(c); setLog(l); setReminder(r);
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
    if (loaded) saveSetting(STAMP_BOOK_KEY, stampBook).catch(() => {});
  }, [stampBook, loaded]);
  useEffect(() => {
    if (loaded) saveSetting(STAMP_ALBUM_KEY, album).catch(() => {});
  }, [album, loaded]);
  useEffect(() => {
    if (loaded) saveSetting(PET_KEY, pet).catch(() => {});
  }, [pet, loaded]);
  // 타이머가 도는 동안 1초마다 화면 갱신 (시간 자체는 시작 시각으로 계산해서, 앱이 잠깐 꺼져도 정확함)
  useEffect(() => {
    if (!timer) return;
    const id = setInterval(() => setNow(nowMs()), 1000);
    return () => clearInterval(id);
  }, [timer]);
  // 앱으로 돌아오면 '오늘' 날짜를 새로 (자정이 지났을 수 있음 → 연속 기록·알림 다시 계산)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') { setNow(nowMs()); setPet((p) => visitPet(p, dayKey(new Date()))); } });
    return () => sub.remove();
  }, []);

  const today = dayKey(new Date(now));
  const days = useMemo(() => practiceDays(goals, log), [goals, log]);
  const streak = currentStreak(days, today);
  // 내 비둘기가 자라는 날 수: 목표를 지워도 앨범에 남은 도장 날짜로 셈
  const petDayList = useMemo(() => [...new Set([...days, ...album.items.map((x) => x.day)])].sort(), [days, album]);
  const petDays = petDayList.length;
  const egg = useMemo(() => eggOf(pet.hatched ?? [], petDayList, stampBook), [pet.hatched, petDayList, stampBook]);
  const warmth = useMemo(() => warmthOf(egg.since, log, goals), [egg, log, goals]);
  const choosePal = (id: AnimalId | null) => setPet((p) => chooseFriend(p, id));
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

  // 💾 백업 만들기·합치기. 파일을 고르는 동안 기록이 바뀔 수 있어서, 부르는 순간의 최신 기록을 씀
  const recordsRef = useRef<Records>({ goals, log, book: stampBook, album, pet, tones: tones.list });
  useEffect(() => { recordsRef.current = { goals, log, book: stampBook, album, pet, tones: tones.list }; });
  const backup = {
    make: () => makeBackup(recordsRef.current, new Date().toISOString()),
    restore: (b: Records) => {
      const old = recordsRef.current, m = mergeRecords(old, b);
      setGoals(m.goals); setLog(m.log); setStampBook(m.book); setAlbum(m.album); setPet(m.pet); toneActions.merge(b.tones);
      return { goals: m.goals.length - old.goals.length, stamps: m.album.items.length - old.album.items.length, tones: m.tones.length - old.tones.length };
    },
    recordings: goals.filter((g) => g.recordingUri).length,
    exportAll: async (onProgress: (done: number, total: number) => void) => {
      const items = recordsRef.current.goals.flatMap((g) => (g.recordingUri ? [{ uri: g.recordingUri, name: exportName(g), id: g.id, sec: g.recordingSec }] : []));
      const saved = await exportRecordings(items, exportFolder(dayKey(new Date())), (n) => onProgress(n, items.length));
      return saved === null ? null : { saved, failed: items.length - saved };
    },
    // 하나 넣을 때마다 바로 저장 (중간에 앱이 꺼져도 넣은 것까지는 남음)
    importAll: (onProgress: (done: number, total: number) => void) => importRecordings(recordsRef.current.goals, (id, uri, sec) => {
      const now = recordsRef.current.goals.find((g) => g.id === id);
      if (!now || now.recordingUri) return deleteRecording(uri); // 그사이 목표가 지워졌거나 새로 녹음함
      setGoals((prev) => prev.map((g) => (g.id === id && !g.recordingUri ? { ...g, recordingUri: uri, ...(sec ? { recordingSec: sec } : {}) } : g)));
    }, onProgress),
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
    if (!same) { const t0 = nowMs(); setNow(t0); setTimer({ goalId: goal.id, startedAt: t0 }); if (!busy) wakeTone(goal); }
  };
  const openCompare = (goal: Goal) => {
    const first = firstRecordingFor(goals, goal);
    if (!first) return;
    stopListening();
    setComparePair({ first, previous: previousRecordingFor(goals, goal), now: goal });
  };

  const setRecording = (id: string, uri: string, sec: number) => {
    const oldUri = goals.find((g) => g.id === id)?.recordingUri;
    // 녹음 길이(초)도 같이 저장 (1.1 나눔에서 보여 주고 서버에 보냄). 0이면 예전 길이를 지움
    // 나눈 기록(share)은 그대로 둠 → 녹음이 바뀌었으니 카드에 '새 녹음으로 바꾸기'가 보임
    setGoals((prev) => prev.map((g) => {
      if (g.id !== id) return g;
      const next = { ...g, recordingUri: uri };
      if (sec >= 1) next.recordingSec = sec;
      else delete next.recordingSec;
      delete next.recordingSong;
      return next;
    }));
    if (oldUri !== uri) deleteRecording(oldUri); // 다시 녹음했으면 이전 파일 정리
  };

  const stopListening = () => { player.pause(); setSelectedId(null); };
  const busy = !!recordingId || !!countingId || !!preparingId || !!mixingId || saving;
  const { celebrate, shakeStyle, partyView } = useStampParty(reduceMotion, busy, stopListening); // 숨은 도장 등장 효과

  // 녹음: 마이크 준비 → 카운트인(1·2마디) → 녹음 시작. 🎧 노래가 나오는 녹음은 메트로놈 없이 노래와 함께 바로 시작
  const startRecording = async (goal: Goal) => {
    if (busy || metronome.counting) return showDialog(t('이미 다른 녹음을 하고 있어요'));
    setPreparingId(goal.id);
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) return showDialog(t('마이크 권한이 필요해요'), t(ON_MAC ? '시스템 설정 > 개인정보 보호 및 보안 > 마이크에서 이 앱을 허용해 주세요.' : '설정 > 앱 > 마이크에서 허용해 주세요.'));
      stopListening();
      await setMode(RECORD_MODE);
      wakeTone(goal);
      cueSong(); // 🎧 같이 시작할 노래를 시작할 자리에 갖다 둠
      await recorder.prepare(); // 미리 준비해 둬야 마지막 박 직후 바로 녹음됨
      const begin = () => {
        recorder.record();
        together.current = startSong(); // 녹음이 먼저라 노래 앞부분이 잘리지 않음
        setCountingId(null);
        setRecordingId(goal.id);
      };
      if (songPlays()) {
        await new Promise((done) => setTimeout(done, SETTLE_MS));
        metronome.stop(); // 준비하는 사이에 누른 '미리 듣기'가 노래 위에 울리지 않게
        return begin();
      }
      setCountingId(goal.id);
      metronome.start(countIn, begin);
    } catch {
      metronome.stop();
      recorder.release();
      setCountingId(null);
      showDialog(t('녹음을 시작하지 못했어요'), t('잠시 후 다시 시도해 주세요.'));
    } finally {
      setPreparingId(null);
    }
  };

  const cancelCountIn = () => {
    metronome.cancel();
    if (countingId) recorder.release(); // 톤 녹음 준비로 켜 둔 마이크 끄기
    setCountingId(null);
    setMode(PLAY_MODE).catch(() => {});
  };

  /** 🎧 녹음 파일에 노래 섞기. 섞는 동안은 듣기·다시 녹음을 막음. 됐으면 true */
  const mixSong = async (id: string, uri: string, job: MixJob): Promise<boolean> => {
    setMixingId(id);
    try {
      await mixIntoTake(uri, job);
      return true;
    } catch {
      return false;
    } finally {
      setMixingId(null);
      // 섞는 동안 목표를 지웠으면, 섞은 파일이 남지 않게
      if (!recordsRef.current.goals.some((g) => g.id === id)) deleteRecording(uri);
    }
  };

  const stopRecording = async () => {
    const id = recordingId;
    setSaving(true);
    setRecordingId(null);
    metronome.stop(); // 녹음 중 메트로놈 끄기
    const played = together.current;
    together.current = null;
    try {
      const stopping = recorder.stop();
      played?.stop(); // 녹음을 멈춘 다음에 노래도 바로 멈춤 (저장이 끝날 때까지 계속 나오지 않게)
      const { uri, clipped, interrupted, overload, durationMs, song, mixClipped, elsewhere } = await stopping.finally(() => played?.rewind());
      await setMode(PLAY_MODE);
      let mixFailed = false;
      if (id && uri) {
        const kept = await keepRecording(uri, id);
        setRecording(id, kept, Math.round(durationMs / 1000));
        // 🎧 폰: 연주만 담긴 녹음을 먼저 저장해 두고, 그 파일에 노래를 섞음
        if (song?.how === 'todo') mixFailed = !(await mixSong(id, kept, song.job));
        if (song && (song.how === 'in' || (song.how === 'todo' && !mixFailed))) {
          setGoals((prev) => prev.map((g) => (g.id === id && g.recordingUri === kept ? { ...g, recordingSong: song.name } : g)));
        }
      }
      if (mixFailed) showDialog(t('노래를 녹음에 넣지 못했어요'), t('연주만 담긴 녹음은 그대로 저장했어요.'));
      else if (song?.how === 'cut' && (!song.rig || !interrupted)) showDialog(t('녹음이 중간에 끊겼어요'), t('화면이 잠기거나 전화가 오거나 다른 앱을 쓰면 녹음이 잠깐 멈출 수 있어요. 그래서 노래는 넣지 않고, 연주만 담긴 녹음을 저장했어요.'));
      else if (song?.how === 'unsupported' && backingSettings().on) showDialog(t('노래는 녹음에 안 들어갔어요'), t(NO_MIX));
      else if (interrupted) showDialog(t('녹음이 중간에 끊겼어요'), t('다른 앱(예: 다른 앰프·음악 앱)이 마이크나 소리를 가져가면 녹음이 멈춰요. 다른 앱을 완전히 끄고 다시 녹음해 주세요.')
        + (song?.how === 'cut' ? `\n\n${t('연주만 담긴 녹음은 그대로 저장했어요.')}` : ''));
      else if (overload) showDialog(t('녹음이 끊겼을 수 있어요'), t('계산이 벅차서 소리가 끊길 수 있어요. NAM을 Lite로 바꾸거나 하나만 써 보세요.'));
      else if (elsewhere !== undefined) showDialog(t('녹음에 연주 소리가 거의 없어요'), `${t('{n}번 입력에서 소리가 나요. 악기를 거기에 꽂았으면 입력 채널을 {n}번으로 바꿔 주세요.', { n: elsewhere + 1 })}\n(🎸 Rig > ${rigPhase === 'on' ? '' : `▶ ${t('소리 켜기')} > `}${t('입력 채널')})`);
      else if (clipped) showDialog(t('녹음 소리가 너무 컸어요'), t('찢어진 소리가 섞였을 수 있어요. 🎸 Rig에서 입력 크기나 음량을 낮춰 주세요.'));
      else if (mixClipped) showDialog(t('노래와 연주를 더한 소리가 너무 컸어요'), t('찢어진 소리가 섞였을 수 있어요. "녹음 속 노래 크기"를 줄이고 다시 녹음해 보세요.'));
    } catch {
      showDialog(t('녹음을 저장하지 못했어요'));
    } finally {
      setSaving(false);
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
    if (busy) return showDialog(t('이미 다른 녹음을 하고 있어요')); // 녹음 중에 소리 설정이 바뀌면 녹음이 끊김
    await setMode(PLAY_MODE).catch(() => {});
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
    applyListenVolume(player);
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
  useKeepRate(player, status, rate);

  // 📦 이 목표의 녹음 하나 내보내기. 빠르게 두 번 누르면 한 번만
  // (끝날 때까지 잠그지 않음: 아이폰 공유 창은 앱을 골랐다가 취소하면 끝났다고 알려 주지 않을 때가 있음)
  const exportAt = useRef(0);
  const exportOne = async (goal: Goal) => {
    if (!goal.recordingUri || nowMs() - exportAt.current < 1000) return;
    exportAt.current = nowMs();
    try {
      if (await exportRecording({ uri: goal.recordingUri, name: exportName(goal), id: goal.id })) showDialog(t('녹음을 저장했어요.'));
    } catch {
      showDialog(t('녹음을 내보내지 못했어요'), t('잘 안 됐어요. 다시 시도해 주세요.'));
    }
  };

  const addGoal = (g: Goal) => setGoals((prev) => [g, ...prev]);
  const rename = (id: string, title: string) => setGoals((prev) => renameGoal(prev, id, title));
  /** 🥚 알에서 누가 태어날지 뽑고 바로 저장 */
  const hatch = () => {
    const id = rollAnimal(warmth, pet.hatched ?? [], stampBook);
    if (!id) return null;
    setPet((p) => ({ ...p, hatched: [...(p.hatched ?? []), { id, day: dayKey(new Date()) }] }));
    celebrate(id, 'red', false); // 그림이 흩날리는 효과만
    return id;
  };
  const changeInk = (next: InkChoice) => { setInk(next); saveSetting(INK_KEY, next).catch(() => {}); };
  const toggle = (id: string) => {
    const g = goals.find((x) => x.id === id);
    setLastStamped(g && !g.done ? id : null); // 도장을 새로 찍을 때만 쾅! 애니메이션
    const at = new Date();
    if (!g) return;
    const champ = g.stamp ? null : champDue(album); // 도장 50개마다 왕관 동물
    const stamp = g.stamp ?? rollStamp(at, g.instrument, champ ? champAt(champ) : null); // 숨은 도장: 처음 찍을 때 한 번만 뽑음
    const stampInk = rollInk(ink, g); // 도장 색: 고른 색, 가끔 비밀 색
    setAlbum((a) => (g.done ? unstick(a, id) : stick(a, { id, kind: stamp, day: dayKey(at), ink: stampInk }, champ ?? a.champ)));
    if (!g.done && stamp !== 'dove') {
      const section = sectionOf(stamp);
      const book = g.stamp ? stampBook : addToBook(stampBook, stamp, dayKey(at));
      celebrate(stamp, stampInk, !stampBook[stamp], !sectionDone(stampBook, section) && sectionDone(book, section) ? section : undefined);
      setStampBook(book);
    }
    setGoals((prev) => prev.map((x) => {
      if (x.id !== id) return x;
      if (x.done) { const { doneAt: _drop, ...rest } = x; return { ...rest, done: false }; }
      return { ...x, done: true, stamp, ink: stampInk, doneAt: dayKey(at) }; // 도장 받은 날 = 연습한 날 (🔥 연속 기록)
    }));
  };
  // 폰에서 목표 지우기 (녹음 파일도). 연습한 시간은 기록에 남김
  const dropGoal = (id: string) => {
    if (selectedId === id) stopListening();
    if (timer?.goalId === id) stopTimer();
    deleteRecording(goals.find((g) => g.id === id)?.recordingUri);
    setGoals((prev) => prev.filter((g) => g.id !== id));
  };
  // 서버 응답을 기다린 뒤에 지울 때는 그때의 최신 화면 상태로 지워야 해서 ref 로 들고 있음
  const dropGoalRef = useRef(dropGoal);
  useEffect(() => { dropGoalRef.current = dropGoal; });
  // 1.1 나눔: 나눈 글을 먼저 지우고(서버에 정말 없으면 그냥 통과), 성공하면 폰에서도 지움. 실패하면 목표는 남겨 둠
  const removeWithPost = async (id: string, postId: string) => {
    try {
      await deleteGoalPost({ remove: deletePost, find: myPostForGoal }, id, postId);
    } catch (e) {
      return showDialog(t(sharingErrorMessage(e)));
    }
    dropGoalRef.current(id);
  };
  const remove = (id: string) => {
    if ([recordingId, countingId, preparingId].includes(id)) return showDialog(t('녹음 중에는 지울 수 없어요'), t('먼저 녹음을 멈춰 주세요.'));
    const goal = goals.find((g) => g.id === id);
    if (SHARING_ENABLED && goal?.share) {
      const share = goal.share;
      const cancel = { text: t('취소'), style: 'cancel' as const };
      const phoneOnly = { text: t('폰에서만 지우기'), style: 'destructive' as const, onPress: () => dropGoal(id) };
      if (canManageShare(goal, auth.userId)) {
        return showDialog(t('올린 목표예요'), t('폰에서만 지울까요, 올린 글까지 지울까요?'), [
          cancel, phoneOnly,
          { text: t('올린 글까지 지우기'), style: 'destructive', onPress: () => { void removeWithPost(id, share.postId); } },
        ]);
      }
      // 다른 계정(또는 로그아웃 상태)으로 나눈 글은 여기서 지울 수 없음
      return showDialog(t('올린 목표예요'), t('다른 계정으로 올린 글이라 폰에서만 지울 수 있어요'), [cancel, phoneOnly]);
    }
    showDialog(t('이 목표를 지울까요?'), t('녹음도 함께 지워져요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('지우기'), style: 'destructive', onPress: () => dropGoal(id) },
    ]);
  };

  // 1.1 나눔 시트가 바꾼 목표 반영: 나눔 기록(share)·공개 범위만 최신 목표에 덮어씀 (그사이 바뀐 녹음·도장 등은 지키기)
  const saveShared = useCallback((saved: Goal) => {
    setGoals((prev) => prev.map((g) => {
      if (g.id !== saved.id) return g;
      const next = { ...g, visibility: saved.visibility };
      if (saved.share) next.share = saved.share;
      else delete next.share;
      return next;
    }));
    setSyncTick((n) => n + 1); // 서버 상태(좋아요 수 등)를 다시 불러옴
  }, []);
  const shareGoal = shareId ? goals.find((g) => g.id === shareId) ?? null : null;

  // 1.1 나눔: 목표 탭이 보이고 나눔 준비가 끝났으면, 내가 나눈 글들의 서버 상태를 불러와 반영
  // (범위·팀이 다른 곳에서 바뀌었으면 따라감. 폰이 아는 글이 없으면 이 목표로 서버에 있는 글을 찾아 다시 잇고, 정말 없으면 share 를 뺌)
  const userId = auth.userId;
  const gateReady = sharing.gate === 'ready';
  // [목표 id, 글 id] 묶음들을 글자로 (바뀌었을 때만 다시 물어보게)
  const ownedKey = useMemo(() => {
    const owned = SHARING_ENABLED && userId ? goals.flatMap((g) => (g.share?.ownerId === userId ? [[g.id, g.share.postId]] : [])) : [];
    return owned.length > 0 ? JSON.stringify(owned.sort()) : '';
  }, [goals, userId]);
  useEffect(() => {
    if (!SHARING_ENABLED || !active || !loaded || !gateReady || !userId || !ownedKey) return;
    let cancelled = false;
    const asked = JSON.parse(ownedKey) as [string, string][];
    void (async () => {
      const stats = await getMyPostStats(asked.map(([, postId]) => postId));
      if (cancelled) return;
      setPostStats({ userId, stats });
      // 서버에 없다는 글: 이 목표로 다른 글이 있는지 하나씩 물어봄 (한 번에 20개까지. 기록이 바뀌면 나머지를 이어서 물어봄)
      const found = new Map<string, FoundPost | null>(); // 글 id → 찾은 글 (못 물어봤으면 넣지 않음)
      for (const [goalId, postId] of asked.filter(([, p]) => !stats[p]).slice(0, 20)) {
        try {
          found.set(postId, await myPostForGoal(goalId));
        } catch {
          break; // 인터넷이 안 되면 다음에 다시
        }
        if (cancelled) return;
      }
      const askedSet = new Set(asked.map(([, postId]) => postId));
      setGoals((prev) => {
        let changed = false;
        const next = prev.map((g) => {
          // 물어본 글만 반영 (그사이 새로 만든 글을 '서버에 없음'으로 오해해서 지우지 않게)
          if (!g.share || g.share.ownerId !== userId || !askedSet.has(g.share.postId)) return g;
          const st = stats[g.share.postId];
          const ng = st ? applyServerStats(g, { visibility: st.visibility, teamId: st.teamId, status: st.status })
            : relinkMissing(g, found.get(g.share.postId), userId);
          if (ng !== g) changed = true;
          return ng;
        });
        return changed ? next : prev;
      });
    })().catch(() => {}); // 인터넷이 안 되면 다음에 다시
    return () => { cancelled = true; };
  }, [active, loaded, gateReady, userId, ownedKey, syncTick]);
  const likeCountOf = (g: Goal): number | null => {
    if (!gateReady || !g.share || !postStats || postStats.userId !== userId) return null;
    return postStats.stats[g.share.postId]?.likeCount ?? null;
  };

  const doneCount = goals.filter((g) => g.done).length;

  return (
    <View style={{ flex: 1 }}>
        <Animated.View style={[s.inner, shakeStyle]}>
          <FlatList
            renderScrollComponent={renderLockScroll} // 노브를 끄는 동안 목록이 밀리지 않게
            data={goals}
            keyExtractor={(g) => g.id}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
            contentContainerStyle={{ paddingBottom: 40 }}
            extraData={[lang, timer, now, rigPhase, tones, auth.profile, auth.email, recordingId, countingId, preparingId, mixingId, recorder.song, selectedId, status.playing, status.currentTime, rate, recorder.durationMillis, lastStamped, reduceMotion, userId, gateReady, postStats]}
            ListHeaderComponent={
              <View>
                <View style={s.topRow}>
                  <CButton small style={s.topBtn} label={streak > 0 ? `🔥 ${t('{n}일 연속', { n: streak })}` : `📅 ${t('연습 기록')}`}
                    accessibilityLabel={t('연습 기록 보기')} onPress={() => setRecordOpen(true)} color={streak > 0 ? colors.yellow : colors.card} shape={2} />
                  <CButton small style={s.topBtn} label={`📖 ${t('도장 앨범')}`} onPress={() => setAlbumOpen(true)} color={colors.card} />
                  {SHARING_ENABLED && <CButton small style={s.topBtn} label={auth.profile ? auth.profile.nickname : auth.email ? `👤 ${t('프로필')}` : `👤 ${t('로그인')}`}
                    icon={auth.profile && auth.userId ? <UserAvatar userId={auth.userId} size={24} /> : undefined}
                    accessibilityLabel={t('내 계정')} onPress={() => setAccountOpen(true)} color={colors.card} />}
                  {TONE_SUPPORTED && <CButton small style={s.topBtn} label={rigPhase === 'on' ? '🔊 Rig' : '🎸 Rig'} accessibilityLabel={rigPhase === 'on' ? t('Rig 소리 켜짐') : 'Rig'}
                    onPress={() => setRigOpen(true)} color={rigPhase === 'on' ? colors.sky : colors.card} />}
                  <CButton small style={s.topBtn} label="⚙️" accessibilityLabel={t('설정')} onPress={() => setSettingsOpen(true)} color={colors.card} shape={3} />
                </View>
                <CText bold style={s.h1}>🎵 {t('오늘의 연습 목표')}</CText>
                <CText style={s.sub}>
                  {goals.length > 0 ? t('도장 {done}개 / 목표 {total}개 · 오늘도 한 걸음씩!', { done: doneCount, total: goals.length }) : t('작은 목표 하나부터 시작해 봐요!')}
                </CText>
                {loaded && <PetRow pet={pet} days={petDays} today={today} egg={egg} reduceMotion={reduceMotion}
                  onSeen={(stage) => setPet((p) => seePet(p, stage))} onHatch={busy ? undefined : () => setHatching(true)} />}
                <GoalForm onAdd={addGoal} notify={(t) => showDialog(t)} />
                {/* 노래와 같이 시작하는 녹음에는 메트로놈을 안 쓰니까 숨김 (🎧 칸에서 '같이 시작'을 끄면 다시 나옴) */}
                {!songJoins && <CountInBar value={countIn} onChange={setCountIn} onPreview={previewCountIn} previewing={metronome.counting && !countingId} />}
                <BackingBar />
                {goals.length > 0 && <CText bold style={s.section}>📒 {t('내 목표')}</CText>}
              </View>
            }
            ListEmptyComponent={<CText style={s.empty}>{loaded ? t('아직 목표가 없어요.\n위에서 첫 목표를 선언해 보세요! 🐣') : t('불러오는 중…')}</CText>}
            renderItem={({ item, index }) => (
              <GoalCard
                goal={item} index={index} reduceMotion={reduceMotion} stampAnimate={lastStamped === item.id}
                isRec={recordingId === item.id} isCounting={countingId === item.id} isPreparing={preparingId === item.id} recSeconds={recorder.durationMillis / 1000} recInput={recorder.inputName}
                recSong={recorder.song} isMixing={mixingId === item.id}
                busy={busy && recordingId !== item.id && countingId !== item.id}
                selected={selectedId === item.id}
                timerSec={timer?.goalId === item.id ? sessionSeconds(timer.startedAt, now) : null}
                compare={!firstRecordingFor(goals, item) ? 'none' : previousRecordingFor(goals, item) ? 'three' : 'first'}
                onTimer={() => onTimerPress(item)} onCompare={() => openCompare(item)}
                player={{ playing: status.playing, current: status.currentTime, duration: status.duration, rate }}
                onToggle={() => toggle(item.id)} onDelete={() => remove(item.id)} onRecord={() => onRecordPress(item)}
                onSelect={() => select(item)} onRename={(t) => rename(item.id, t)} onPlayToggle={playToggle} onSkip={skip} onRate={changeRate} onExport={() => exportOne(item)}
                tone={TONE_SUPPORTED && tones.list.length > 0 ? { name: tones.list.find((x) => x.id === item.toneId)?.name ?? null } : null} onTone={() => setToneGoalId(item.id)}
                shareState={SHARING_ENABLED ? goalShareState(item, userId) : 'none'} likeCount={SHARING_ENABLED ? likeCountOf(item) : null}
                onShare={() => { setShareId(item.id); setShareOpen(true); }}
              />
            )}
          />
        </Animated.View>
        {hatching && !busy && <HatchShow reduceMotion={reduceMotion} onHatch={hatch} onChoose={choosePal} onClose={() => setHatching(false)} />}
        {partyView}
        <PeekingAnimals enabled={active && !reduceMotion && !busy} />
        {metronome.counting && <CountInOverlay beat={metronome.beat} total={countInBeats(countIn)} preview={!countingId} onCancel={cancelCountIn} />}
        {dialogView}
        {SHARING_ENABLED && <AccountSheet visible={accountOpen} onClose={() => setAccountOpen(false)} />}
        {SHARING_ENABLED && (
          <ShareSheet visible={shareOpen && !!shareGoal} goal={shareGoal} onClose={() => setShareOpen(false)} onSaved={saveShared} />
        )}
        <RecordSheet visible={recordOpen} onClose={() => setRecordOpen(false)} days={days} log={log} today={today} />
        <AlbumSheet visible={albumOpen} onClose={() => setAlbumOpen(false)} album={album} book={stampBook} ink={ink} titleOf={(id) => goals.find((g) => g.id === id)?.title}
          reduceMotion={reduceMotion} canPlay={!busy} onPlay={stopListening}
          friends={{ pet, days: petDays, egg, warmth, onChoose: choosePal }} />
        <CompareSheet pair={comparePair} onClose={() => setComparePair(null)} />
        {TONE_SUPPORTED && <RigSheet visible={rigOpen} onClose={() => setRigOpen(false)} busy={busy} />}
        {TONE_SUPPORTED && <GoalToneSheet goal={goals.find((g) => g.id === toneGoalId) ?? null} onClose={() => setToneGoalId(null)} onLink={linkTone} busy={busy} />}
        <SettingsSheet visible={settingsOpen} onClose={() => setSettingsOpen(false)}
          reminder={reminder} onReminderChange={changeReminder} ink={ink} onInkChange={changeInk} backup={backup}
          onShowOnboarding={() => {
            // 창 두 개를 겹쳐 띄우면 아이폰에서 안 열려서, 설정 창이 닫힌 뒤에 안내를 띄움
            setSettingsOpen(false);
            setTimeout(onShowOnboarding, Platform.OS === 'web' ? 0 : 450);
          }} />
    </View>
  );
}

const s = StyleSheet.create({
  inner: { flex: 1, paddingHorizontal: 16, paddingTop: Platform.select({ web: 24, default: 8 }) },
  // alignSelf: 글자 길이만큼만 기울여야 넓은 화면에서 아래 줄과 겹치지 않음
  h1: { fontSize: 36, lineHeight: 40, transform: [{ rotate: '-1.5deg' }], marginBottom: 2, alignSelf: 'flex-start' },
  // 긴 닉네임이면 다음 줄로 넘어감 (연습 기록 버튼이 화면 밖으로 밀려나지 않게)
  topRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 4, marginBottom: 2 },
  topBtn: { paddingHorizontal: 7, minWidth: 40 }, // 작은 아이폰에서도 ⚙️까지 한 줄에
  sub: { fontSize: 18, color: colors.inkSoft, marginBottom: 14 },
  section: { fontSize: 24, marginBottom: 8 },
  empty: { textAlign: 'center', color: colors.inkSoft, marginTop: 20, fontSize: 20, lineHeight: 26 },
});
