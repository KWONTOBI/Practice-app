import { useState } from 'react';
import { SafeAreaView, View, Text, TextInput, Pressable, FlatList, StyleSheet, Alert, ScrollView } from 'react-native';
import { StatusBar } from 'expo-status-bar';

const OTHER = '기타';
const INSTRUMENTS = ['어쿠스틱 기타', '일렉 기타', '베이스', '드럼', '피아노', '보컬', '바이올린', '관악기', OTHER];
const GOAL_TYPES = ['서적', '곡', '릭', '기타'];
const VISIBILITY = ['나만', '친구만', '우리팀만', '모두'];

type Goal = { id: string; title: string; type: string; instrument: string; visibility: string; done: boolean; date: string };

function Chips({ items, value, onChange }: { items: string[]; value: string; onChange: (v: string) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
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

  const add = () => {
    const inst = instrument === OTHER ? customInst.trim() : instrument;
    const t = type === OTHER ? customType.trim() : type;
    if (!title.trim()) return Alert.alert('목표를 입력해 주세요');
    if (!inst) return Alert.alert('악기 이름을 입력해 주세요');
    if (!t) return Alert.alert('목표 종류를 입력해 주세요');
    setGoals([{ id: String(Date.now()), title: title.trim(), type: t, instrument: inst, visibility, done: false,
      date: new Date().toISOString().slice(0, 10) }, ...goals]);
    setTitle('');
  };
  const toggle = (id: string) => setGoals(goals.map((g) => (g.id === id ? { ...g, done: !g.done } : g)));
  const remove = (id: string) => Alert.alert('삭제할까요?', '', [
    { text: '취소', style: 'cancel' },
    { text: '삭제', style: 'destructive', onPress: () => setGoals(goals.filter((g) => g.id !== id)) },
  ]);

  return (
    <SafeAreaView style={s.wrap}>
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
        ListEmptyComponent={<Text style={s.empty}>아직 목표가 없어요. 첫 목표를 선언해 보세요!</Text>}
        renderItem={({ item }) => (
          <Pressable onPress={() => toggle(item.id)} onLongPress={() => remove(item.id)} style={s.card}>
            <Text style={[s.title, item.done && s.done]}>{item.done ? '✅ ' : '⬜ '}{item.title}</Text>
            <Text style={s.meta}>{item.instrument} · {item.type} · {item.visibility} · {item.date}</Text>
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  wrap: { flex: 1, padding: 16, paddingTop: 48, backgroundColor: '#fafafa' },
  h1: { fontSize: 24, fontWeight: '700', marginBottom: 12 },
  label: { fontSize: 13, color: '#666', marginBottom: 4 },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, backgroundColor: '#eee', marginRight: 6, minHeight: 36 },
  chipOn: { backgroundColor: '#4f46e5' },
  chipText: { color: '#333' }, chipTextOn: { color: '#fff', fontWeight: '600' },
  row: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  input: { borderWidth: 1, borderColor: '#ddd', borderRadius: 8, padding: 10, backgroundColor: '#fff', marginBottom: 8 },
  btn: { backgroundColor: '#4f46e5', borderRadius: 8, paddingHorizontal: 16, justifyContent: 'center', marginBottom: 8 },
  btnText: { color: '#fff', fontWeight: '700' },
  card: { backgroundColor: '#fff', padding: 14, borderRadius: 10, marginBottom: 8, borderWidth: 1, borderColor: '#eee' },
  title: { fontSize: 16 }, done: { textDecorationLine: 'line-through', color: '#999' },
  meta: { fontSize: 12, color: '#888', marginTop: 4 },
  empty: { textAlign: 'center', color: '#aaa', marginTop: 40 },
});
