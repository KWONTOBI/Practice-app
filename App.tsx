import { useEffect, useState } from 'react';
import { SafeAreaView, View, Text, TextInput, Pressable, FlatList, StyleSheet, ScrollView, Platform } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  useAudioRecorder, useAudioRecorderState, useAudioPlayer, useAudioPlayerStatus,
  RecordingPresets, requestRecordingPermissionsAsync, setAudioModeAsync,
} from 'expo-audio';
import { Goal } from './src/goals';
import { loadGoals, saveGoals } from './src/storage';
import { useDialog } from './src/dialog';
import { deleteRecording } from './src/recordingFiles';

const OTHER = '기타';
const INSTRUMENTS = ['어쿠스틱 기타', '일렉 기타', '베이스', '드럼', '피아노', '보컬', '바이올린', '관악기', OTHER];
const GOAL_TYPES = ['서적', '곡', '릭', '기타'];
const VISIBILITY = ['나만', '친구만', '우리팀만', '모두'];

// 웹은 녹음 파일이 새로고침하면 사라져서, 서버 연결(4단계) 전까지 녹음을 막아둠.
const CAN_RECORD = Platform.OS !== 'web';
const fmt = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;

function Chips({ items, value, onChange }: { items: string[]; value: string; onChange: (v: string) => void }) {
  return (
    // flexGrow 0: 남는 세로 공간을 차지해 칩이 길쭉해지지 않게 / alignItems center: 칩 높이를 글자에 맞춤
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipRow} contentContainerStyle={s.chipRowInner}>
      {items.map((it) => (
        <Pressable key={it} onPress={() => onChange(it)} style={[s.chip, value === it && s.chipOn]}>
          <Text style={value === it ? s.chipTextOn : s.chipText}>{it}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}

export default function App() {
  const [goals, setGoals] = useState<Goal[]>([]);
  const [title, setTitle] = useState('');
  const [type, setType] = useState('곡');
  const [instrument, setInstrument] = useState('일렉 기타');
  const [customInst, setCustomInst] = useState('');
  const [customType, setCustomType] = useState('');
  const [visibility, setVisibility] = useState('나만');
  const [loaded, setLoaded] = useState(false);
  const { showDialog, dialogView } = useDialog();

  // 녹음기: 'document' 폴더에 저장해야 기기가 정리할 때 지워지지 않음.
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, directory: 'document' });
  const recState = useAudioRecorderState(recorder);
  const [recordingId, setRecordingId] = useState<string | null>(null);
  // 재생기: 하나만 두고 듣고 싶은 녹음으로 바꿔 끼움.
  const player = useAudioPlayer();
  const playerStatus = useAudioPlayerStatus(player);
  const [playingId, setPlayingId] = useState<string | null>(null);

  // 앱을 켤 때 저장된 목표 불러오기
  useEffect(() => {
    loadGoals().then((saved) => { setGoals(saved); setLoaded(true); });
  }, []);
  // 목표가 바뀔 때마다 자동 저장 (불러오기 전에 빈 목록으로 덮어쓰지 않도록 loaded 확인)
  useEffect(() => {
    if (loaded) saveGoals(goals).catch(() => showDialog('저장에 실패했어요', '기기 저장 공간을 확인해 주세요.'));
  }, [goals, loaded, showDialog]);

  const setRecording = (id: string, uri: string) => {
    const oldUri = goals.find((g) => g.id === id)?.recordingUri;
    setGoals((prev) => prev.map((g) => (g.id === id ? { ...g, recordingUri: uri } : g)));
    if (oldUri !== uri) deleteRecording(oldUri); // 다시 녹음했으면 이전 파일 정리
  };

  const startRecording = async (goal: Goal) => {
    if (!CAN_RECORD) return showDialog('웹에서는 아직 녹음할 수 없어요', '휴대폰 앱에서 녹음해 주세요.');
    if (recordingId) return showDialog('이미 다른 목표를 녹음 중이에요');
    const perm = await requestRecordingPermissionsAsync();
    if (!perm.granted) return showDialog('마이크 권한이 필요해요', '설정 > 앱 > 마이크에서 허용해 주세요.');
    try {
      player.pause();
      setPlayingId(null);
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      setRecordingId(goal.id);
    } catch {
      showDialog('녹음을 시작하지 못했어요', '잠시 후 다시 시도해 주세요.');
    }
  };

  const stopRecording = async () => {
    const id = recordingId;
    setRecordingId(null);
    try {
      await recorder.stop();
      // 녹음 모드를 끄지 않으면 아이폰에서 재생 소리가 작은 수화기 스피커로 나옴
      await setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false });
      if (id && recorder.uri) setRecording(id, recorder.uri);
    } catch {
      showDialog('녹음을 저장하지 못했어요');
    }
  };

  const onRecordPress = (goal: Goal) => {
    if (recordingId === goal.id) return stopRecording();
    if (!goal.recordingUri) return startRecording(goal);
    showDialog('다시 녹음할까요?', '이전 녹음은 새 녹음으로 바뀌어요.', [
      { text: '취소', style: 'cancel' },
      { text: '다시 녹음', onPress: () => startRecording(goal) },
    ]);
  };

  const onPlayPress = (goal: Goal) => {
    if (!goal.recordingUri) return;
    if (playingId === goal.id && playerStatus.playing) return player.pause();
    if (playingId !== goal.id) {
      player.replace({ uri: goal.recordingUri });
      setPlayingId(goal.id);
    } else if (playerStatus.didJustFinish || playerStatus.currentTime >= playerStatus.duration) {
      player.seekTo(0); // 끝까지 들었으면 처음부터
    }
    player.play();
  };

  const add = () => {
    const inst = instrument === OTHER ? customInst.trim() : instrument;
    const t = type === OTHER ? customType.trim() : type;
    if (!title.trim()) return showDialog('목표를 입력해 주세요');
    if (!inst) return showDialog('악기 이름을 입력해 주세요');
    if (!t) return showDialog('목표 종류를 입력해 주세요');
    setGoals((prev) => [{ id: String(Date.now()), title: title.trim(), type: t, instrument: inst, visibility, done: false,
      date: new Date().toISOString().slice(0, 10) }, ...prev]);
    setTitle('');
  };
  const toggle = (id: string) => setGoals((prev) => prev.map((g) => (g.id === id ? { ...g, done: !g.done } : g)));
  const remove = (id: string) => {
    if (recordingId === id) return showDialog('녹음 중에는 삭제할 수 없어요', '먼저 녹음을 멈춰 주세요.');
    showDialog('삭제할까요?', '', [
      { text: '취소', style: 'cancel' },
      { text: '삭제', style: 'destructive', onPress: () => {
        if (playingId === id) { player.pause(); setPlayingId(null); }
        deleteRecording(goals.find((g) => g.id === id)?.recordingUri);
        setGoals((prev) => prev.filter((g) => g.id !== id));
      } },
    ]);
  };

  return (
    // SafeAreaView는 여백(padding)을 자기 값으로 덮어써서, 여백은 안쪽 View(s.inner)에 줌
    <SafeAreaView style={s.wrap}>
      <View style={s.inner}>
        <StatusBar style="auto" />
        <Text style={s.h1}>🎵 오늘의 연습 목표</Text>
        <Text style={s.label}>악기</Text>
        <Chips items={INSTRUMENTS} value={instrument} onChange={setInstrument} />
        {instrument === OTHER && (
          <TextInput style={s.input} placeholder="악기 이름 (예: 우쿨렐레)" value={customInst} onChangeText={setCustomInst} />
        )}
        <Text style={s.label}>종류</Text>
        <Chips items={GOAL_TYPES} value={type} onChange={setType} />
        {type === OTHER && (
          <TextInput style={s.input} placeholder="종류 직접 입력 (예: 스케일, 청음)" value={customType} onChangeText={setCustomType} />
        )}
        <Text style={s.label}>공개 범위</Text>
        <Chips items={VISIBILITY} value={visibility} onChange={setVisibility} />
        <View style={s.row}>
          <TextInput style={[s.input, { flex: 1 }]} placeholder="예: 펜타토닉 릭 #3 BPM 100" value={title}
            onChangeText={setTitle} onSubmitEditing={add} />
          <Pressable style={s.btn} onPress={add}><Text style={s.btnText}>추가</Text></Pressable>
        </View>
        <FlatList
          data={goals}
          keyExtractor={(g) => g.id}
          extraData={[recordingId, playingId, playerStatus.playing, recState.durationMillis]}
          ListEmptyComponent={<Text style={s.empty}>{loaded ? '아직 목표가 없어요. 첫 목표를 선언해 보세요!' : '불러오는 중…'}</Text>}
          renderItem={({ item }) => {
            const isRec = recordingId === item.id;
            const isPlaying = playingId === item.id && playerStatus.playing;
            return (
              <Pressable onPress={() => toggle(item.id)} onLongPress={() => remove(item.id)} style={s.card}
                accessibilityRole="checkbox" accessibilityState={{ checked: item.done }}
                accessibilityHint="누르면 완료 표시, 길게 누르면 삭제">
                <Text style={[s.title, item.done && s.done]}>{item.done ? '✅ ' : '⬜ '}{item.title}</Text>
                <Text style={s.meta}>{item.instrument} · {item.type} · {item.visibility} · {item.date}</Text>
                <View style={s.audioRow}>
                  <Pressable onPress={() => onRecordPress(item)} style={[s.audioBtn, isRec && s.recBtn]}
                    disabled={!!recordingId && !isRec} accessibilityRole="button"
                    accessibilityLabel={isRec ? '녹음 멈추기' : '녹음하기'}>
                    <Text style={isRec ? s.btnText : s.audioText}>
                      {isRec ? `⏹ 정지 ${fmt(recState.durationMillis / 1000)}` : item.recordingUri ? '🎙 다시 녹음' : '🎙 녹음'}
                    </Text>
                  </Pressable>
                  {item.recordingUri && !isRec && (
                    <Pressable onPress={() => onPlayPress(item)} style={s.audioBtn} accessibilityRole="button"
                      accessibilityLabel={isPlaying ? '일시정지' : '녹음 듣기'}>
                      <Text style={s.audioText}>
                        {isPlaying ? `⏸ ${fmt(playerStatus.currentTime)} / ${fmt(playerStatus.duration)}` : '▶️ 듣기'}
                      </Text>
                    </Pressable>
                  )}
                </View>
              </Pressable>
            );
          }}
        />
      </View>
      {dialogView}
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, backgroundColor: '#fafafa' },
  // 위쪽 여백: 아이폰은 SafeAreaView가 노치를 피해주고, 안드로이드는 상태바 높이만큼 직접 띄움
  inner: { flex: 1, padding: 16, paddingTop: Platform.select({ ios: 8, android: 40, default: 24 }) },
  h1: { fontSize: 24, fontWeight: '700', marginBottom: 12 },
  label: { fontSize: 13, color: '#666', marginBottom: 4 },
  chipRow: { flexGrow: 0, marginBottom: 8 },
  chipRowInner: { alignItems: 'center' },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#eee', marginRight: 6, minHeight: 36, justifyContent: 'center' },
  chipOn: { backgroundColor: '#4f46e5' },
  chipText: { color: '#333' }, chipTextOn: { color: '#fff', fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, padding: 10, backgroundColor: '#fff', marginBottom: 8 },
  btn: { backgroundColor: '#4f46e5', borderRadius: 8, paddingHorizontal: 16, justifyContent: 'center', marginBottom: 8 },
  btnText: { color: '#fff', fontWeight: '700' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 10, marginBottom: 8, borderWidth: 1, borderColor: '#eee' },
  title: { fontSize: 16 }, done: { textDecorationLine: 'line-through', color: '#999' },
  meta: { fontSize: 12, color: '#888', marginTop: 4 },
  audioRow: { flexDirection: 'row', gap: 8, marginTop: 10 },
  audioBtn: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: '#eef2ff', minHeight: 36 },
  recBtn: { backgroundColor: '#dc2626' },
  audioText: { color: '#4f46e5', fontWeight: '600' },
  empty: { textAlign: 'center', color: '#aaa', marginTop: 40 },
});
