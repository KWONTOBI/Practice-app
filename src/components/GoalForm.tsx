// 새 목표 만들기: 악기 → 종류 → (종류별 상세 칸) → 공개 범위 → 오늘의 목표
import { useState } from 'react';
import { View } from 'react-native';
import { CButton, CInput, Chips, CrayonBox, CText, Label } from './crayon';
import {
  cleanDetails, DETAIL_MAX, Goal, GOAL_TYPES, GoalDetails, INSTRUMENTS, LICK_SOURCES, OTHER_INSTRUMENT as OTHER, TITLE_MAX, validateDetails, VISIBILITY, visibilityName,
} from '../goals';
import { useI18n } from '../i18n/I18nProvider';
import { dayKey } from '../practice';
import { SHARING_ENABLED } from '../features';
import { colors } from '../theme';

// 1.1 나눔: 상세 칸 최대 글자 (서버가 받는 길이와 같음). 나눔이 꺼져 있으면 예전처럼 제한 없음
const detailMax = SHARING_ENABLED ? DETAIL_MAX : undefined;

export function GoalForm({ onAdd, notify }: { onAdd: (g: Goal) => void; notify: (title: string) => void }) {
  const { t, tx } = useI18n();
  const [instrument, setInstrument] = useState<string>(INSTRUMENTS[0]);
  const [customInst, setCustomInst] = useState('');
  const [type, setType] = useState<string>('곡');
  const [customType, setCustomType] = useState('');
  const [visibility, setVisibility] = useState<string>('나만');
  const [title, setTitle] = useState('');
  const [d, setD] = useState<GoalDetails>({});
  const [formKey, setFormKey] = useState(0); // 추가하면 숫자를 바꿔서 입력칸을 새로 만듦 (폰에 남은 글자까지 확실히 비움)
  const set = (k: keyof GoalDetails) => (v: string) => setD((prev) => ({ ...prev, [k]: v }));

  const add = () => {
    const inst = instrument === OTHER ? customInst.trim() : instrument;
    const kind = type === OTHER ? customType.trim() : type;
    if (!inst) return notify(t('악기 이름을 적어 주세요'));
    if (!kind) return notify(t('연습 종류를 적어 주세요'));
    const problem = validateDetails(type, d);
    if (problem) return notify(t(problem));
    const details = cleanDetails(type, d);
    onAdd({
      id: String(Date.now()), title: title.trim() || t('{type} 연습', { type: tx(kind) }), type: kind, instrument: inst, visibility, done: false,
      date: dayKey(new Date()), ...(details ? { details } : {}),
    });
    setTitle('');
    setD({});
    setCustomType('');
    setFormKey((k) => k + 1);
  };

  const bookFields = (
    <>
      <CInput placeholder={t('교재 이름 (예: 재즈 기타 교본)')} value={d.book ?? ''} onChangeText={set('book')} maxLength={detailMax} accessibilityLabel={t('교재 이름')} />
      <CInput placeholder={t('페이지나 챕터 (예: 32쪽, 3장)')} value={d.bookPart ?? ''} onChangeText={set('bookPart')} maxLength={detailMax} accessibilityLabel={t('페이지나 챕터')} />
    </>
  );

  return (
    <CrayonBox color={colors.card} shadow={colors.yellow} style={{ marginBottom: 18 }}>
      <CText bold style={{ fontSize: 22, marginBottom: 6 }}>✏️ {t('오늘은 뭘 연습할까?')}</CText>
      <Label>{t('악기')}</Label>
      <Chips items={INSTRUMENTS} value={instrument} onChange={setInstrument} label={t('악기')} show={tx} />
      {instrument === OTHER && (
        <CInput placeholder={t('악기 이름 (예: 우쿨렐레)')} value={customInst} onChangeText={setCustomInst} accessibilityLabel={t('악기 이름')} />
      )}

      <Label>{t('연습 종류')}</Label>
      <Chips items={GOAL_TYPES} value={type} onChange={(v) => { setType(v); setD({}); }} label={t('연습 종류')} show={tx} />
      <View key={formKey}>
      {type === '교재' && bookFields}
      {type === '앨범' && (
        <>
          <CInput placeholder={t('누구의 앨범? (아티스트)')} value={d.artist ?? ''} onChangeText={set('artist')} maxLength={detailMax} accessibilityLabel={t('아티스트')} />
          <CInput placeholder={t('앨범 이름')} value={d.album ?? ''} onChangeText={set('album')} maxLength={detailMax} accessibilityLabel={t('앨범 이름')} />
        </>
      )}
      {type === '곡' && (
        <>
          <CInput placeholder={t('누구의 곡? (아티스트)')} value={d.artist ?? ''} onChangeText={set('artist')} maxLength={detailMax} accessibilityLabel={t('아티스트')} />
          <CInput placeholder={t('수록 앨범 (몰라도 괜찮아요)')} value={d.album ?? ''} onChangeText={set('album')} maxLength={detailMax} accessibilityLabel={t('수록 앨범')} />
          <CInput placeholder={t('곡 이름')} value={d.song ?? ''} onChangeText={set('song')} maxLength={detailMax} accessibilityLabel={t('곡 이름')} />
        </>
      )}
      {type === '릭' && (
        <>
          <CText style={{ fontSize: 16, color: colors.inkSoft }}>{t('이 릭은 어디서 가져왔나요?')}</CText>
          <Chips items={LICK_SOURCES} value={d.lickFrom ?? ''} label={t('릭 출처')} show={tx}
            onChange={(v) => setD({ lickFrom: v as GoalDetails['lickFrom'] })} />
          {d.lickFrom === '교재' && bookFields}
          {d.lickFrom === '곡' && (
            <>
              <CInput placeholder={t('누구의 곡? (아티스트)')} value={d.artist ?? ''} onChangeText={set('artist')} maxLength={detailMax} accessibilityLabel={t('아티스트')} />
              <CInput placeholder={t('곡 이름')} value={d.song ?? ''} onChangeText={set('song')} maxLength={detailMax} accessibilityLabel={t('곡 이름')} />
            </>
          )}
        </>
      )}
      {type === OTHER && (
        <CInput placeholder={t('종류 직접 입력 (예: 스케일, 청음)')} value={customType} onChangeText={setCustomType} accessibilityLabel={t('연습 종류')} />
      )}
      </View>

      {/* 공개 범위는 공유 기능(1.1)과 함께 보임. 그전엔 모두 '나만' */}
      {SHARING_ENABLED && <>
        <Label>{t('공개 범위')}</Label>
        <Chips items={VISIBILITY} value={visibility} onChange={setVisibility} label={t('공개 범위')} show={(v) => tx(visibilityName(v))} />
      </>}

      <Label>{t('오늘의 목표')}</Label>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start' }}>
        <CInput style={{ flex: 1, minWidth: 0 }} placeholder={t('예: BPM 100으로 3번 완주!')} maxLength={TITLE_MAX} value={title} onChangeText={setTitle}
          onSubmitEditing={add} accessibilityLabel={t('오늘의 목표')} />
        <CButton label={t('추가')} onPress={add} />
      </View>
    </CrayonBox>
  );
}
