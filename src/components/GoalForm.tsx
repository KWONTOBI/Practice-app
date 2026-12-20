// 새 목표 만들기: 악기 → 종류 → (종류별 상세 칸) → 공개 범위 → 오늘의 목표
import { useState } from 'react';
import { View } from 'react-native';
import { CButton, CInput, Chips, CrayonBox, CText, Label } from './crayon';
import { cleanDetails, Goal, GOAL_TYPES, GoalDetails, LICK_SOURCES, TITLE_MAX, validateDetails } from '../goals';
import { colors } from '../theme';

const OTHER = '기타';
const INSTRUMENTS = ['어쿠스틱 기타', '일렉 기타', '베이스', '드럼', '피아노', '보컬', '바이올린', '관악기', OTHER];
const VISIBILITY = ['나만', '친구만', '우리팀만', '모두'];

export function GoalForm({ onAdd, notify }: { onAdd: (g: Goal) => void; notify: (title: string) => void }) {
  const [instrument, setInstrument] = useState('일렉 기타');
  const [customInst, setCustomInst] = useState('');
  const [type, setType] = useState<string>('곡');
  const [customType, setCustomType] = useState('');
  const [visibility, setVisibility] = useState('나만');
  const [title, setTitle] = useState('');
  const [d, setD] = useState<GoalDetails>({});
  const set = (k: keyof GoalDetails) => (v: string) => setD((prev) => ({ ...prev, [k]: v }));

  const add = () => {
    const inst = instrument === OTHER ? customInst.trim() : instrument;
    const t = type === OTHER ? customType.trim() : type;
    if (!inst) return notify('악기 이름을 적어 주세요');
    if (!t) return notify('연습 종류를 적어 주세요');
    const problem = validateDetails(type, d);
    if (problem) return notify(problem);
    const details = cleanDetails(type, d);
    onAdd({
      id: String(Date.now()), title: title.trim() || `${t} 연습`, type: t, instrument: inst, visibility, done: false,
      date: new Date().toISOString().slice(0, 10), ...(details ? { details } : {}),
    });
    setTitle('');
    setD({});
  };

  const bookFields = (
    <>
      <CInput placeholder="교재 이름 (예: 재즈 기타 교본)" value={d.book ?? ''} onChangeText={set('book')} accessibilityLabel="교재 이름" />
      <CInput placeholder="페이지나 챕터 (예: 32쪽, 3장)" value={d.bookPart ?? ''} onChangeText={set('bookPart')} accessibilityLabel="페이지나 챕터" />
    </>
  );

  return (
    <CrayonBox color={colors.card} shadow={colors.yellow} style={{ marginBottom: 18 }}>
      <CText bold style={{ fontSize: 22, marginBottom: 6 }}>✏️ 오늘은 뭘 연습할까?</CText>
      <Label>악기</Label>
      <Chips items={INSTRUMENTS} value={instrument} onChange={setInstrument} label="악기" />
      {instrument === OTHER && (
        <CInput placeholder="악기 이름 (예: 우쿨렐레)" value={customInst} onChangeText={setCustomInst} accessibilityLabel="악기 이름" />
      )}

      <Label>연습 종류</Label>
      <Chips items={GOAL_TYPES} value={type} onChange={(v) => { setType(v); setD({}); }} label="연습 종류" />
      {type === '교재' && bookFields}
      {type === '앨범' && (
        <>
          <CInput placeholder="누구의 앨범? (아티스트)" value={d.artist ?? ''} onChangeText={set('artist')} accessibilityLabel="아티스트" />
          <CInput placeholder="앨범 이름" value={d.album ?? ''} onChangeText={set('album')} accessibilityLabel="앨범 이름" />
        </>
      )}
      {type === '곡' && (
        <>
          <CInput placeholder="누구의 곡? (아티스트)" value={d.artist ?? ''} onChangeText={set('artist')} accessibilityLabel="아티스트" />
          <CInput placeholder="수록 앨범 (몰라도 괜찮아요)" value={d.album ?? ''} onChangeText={set('album')} accessibilityLabel="수록 앨범" />
          <CInput placeholder="곡 이름" value={d.song ?? ''} onChangeText={set('song')} accessibilityLabel="곡 이름" />
        </>
      )}
      {type === '릭' && (
        <>
          <CText style={{ fontSize: 16, color: colors.inkSoft }}>이 릭은 어디서 가져왔나요?</CText>
          <Chips items={LICK_SOURCES} value={d.lickFrom ?? ''} label="릭 출처"
            onChange={(v) => setD({ lickFrom: v as GoalDetails['lickFrom'] })} />
          {d.lickFrom === '교재' && bookFields}
          {d.lickFrom === '곡' && (
            <>
              <CInput placeholder="누구의 곡? (아티스트)" value={d.artist ?? ''} onChangeText={set('artist')} accessibilityLabel="아티스트" />
              <CInput placeholder="곡 이름" value={d.song ?? ''} onChangeText={set('song')} accessibilityLabel="곡 이름" />
            </>
          )}
        </>
      )}
      {type === OTHER && (
        <CInput placeholder="종류 직접 입력 (예: 스케일, 청음)" value={customType} onChangeText={setCustomType} accessibilityLabel="연습 종류" />
      )}

      <Label>공개 범위</Label>
      <Chips items={VISIBILITY} value={visibility} onChange={setVisibility} label="공개 범위" />

      <Label>오늘의 목표</Label>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
        <CInput style={{ flex: 1, minWidth: 0 }} placeholder="예: BPM 100으로 3번 완주!" maxLength={TITLE_MAX} value={title} onChangeText={setTitle}
          onSubmitEditing={add} accessibilityLabel="오늘의 목표" />
        <CButton label="추가" onPress={add} />
      </View>
    </CrayonBox>
  );
}
