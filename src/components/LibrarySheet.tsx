// 📚 보관함 창: 음악·NAM·IR 파일을 종류별 폴더로 정리하고, 태그(여러 개)로 '어떤 곡 연습에 썼는지' 묶어 봄
// pick이 있으면 '고르기' 모드 (플레이어에서 음악 고르기, Rig에서 NAM·IR 고르기)
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { AmpIcon } from './AmpIcon';
import { CButton, CInput, CrayonBox, CText, Label, OptionChips } from './crayon';
import { useLibrary } from '../library/LibraryProvider';
import {
  addFolder, addTag, foldersOf, listItems, moveItem, removeFolder, removeTag, renameFolder, renameItem, renameTag, tagCounts,
  toggleItemTag, type Kind, type LibItem,
} from '../library/library';
import { MAX_IR_SECONDS } from '../tone/tone';
import { useRig } from '../tone/RigProvider';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { useDialog } from '../dialog';
import { ON_MAC, pickFiles } from '../mac';

/** 종류 그림. NAM은 이모지 대신 앰프 헤드 그림(AmpIcon) */
export const KIND_ICON = { mp3: '🎵', ir: '🔊' };

// 고를 수 있는 파일 종류 (아이폰은 .nam을 모르는 파일로 봐서 NAM은 아무 파일이나 고르게 하고 직접 검사)
const PICK_TYPES: Record<Kind, string[]> = {
  mp3: ['audio/*'],
  nam: ['*/*'],
  ir: ['audio/wav', 'audio/x-wav', 'audio/wave', '.wav'],
};

type Prompt = { mode: 'newFolder' | 'renameFolder' | 'newTag' | 'renameTag'; value: string } | null;
type Tab = Kind | 'tags';

/** 보관함 창 (따로 뜨는 창). pick이 있으면 고르고 닫힘 */
export function LibrarySheet({ visible, onClose, kinds, pick, selectedId }: {
  visible: boolean; onClose: () => void; kinds: readonly Kind[]; pick?: (item: LibItem) => void; selectedId?: string | null;
}) {
  const { t } = useI18n();
  const { showDialog, dialogView } = useDialog();
  return (
    <Sheet visible={visible} onClose={onClose} title={`📚 ${t('보관함')}`} overlay={dialogView}>
      <LibraryPanel kinds={kinds} notify={showDialog} selectedId={selectedId}
        pick={pick && ((it) => { pick(it); onClose(); })} />
    </Sheet>
  );
}

type Notify = ReturnType<typeof useDialog>['showDialog'];

/** 보관함 내용. 다른 창 안에 넣어 쓸 수 있음 (창 위에 창을 또 띄우면 아이폰에서 안 열릴 때가 있어서) */
export function LibraryPanel({ kinds, initialKind, pick, selectedId, notify }: {
  /** 보여 줄 종류 (이 빌드에서 쓸 수 있는 것만) */
  kinds: readonly Kind[];
  initialKind?: Kind;
  /** 고르기 모드: 누르면 이것을 부름 */
  pick?: (item: LibItem) => void;
  selectedId?: string | null;
  /** 알림창 (바깥 창의 것을 씀) */
  notify: Notify;
}) {
  const { t } = useI18n();
  const { lib, importFile, update, remove } = useLibrary();
  const { tones } = useRig();
  const [tab, setTab] = useState<Tab>(initialKind ?? kinds[0]);
  const [folder, setFolder] = useState<string | 'all'>('all');
  const [tag, setTag] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [tagDraft, setTagDraft] = useState('');
  const [prompt, setPrompt] = useState<Prompt>(null);
  const [busy, setBusy] = useState(false);

  const kind = tab === 'tags' ? null : tab;
  const folders = kind ? foldersOf(lib, kind) : [];
  // 지운 폴더·태그를 고르고 있으면 '전체'로
  const folderNow = folder !== 'all' && !folders.some((f) => f.id === folder) ? 'all' : folder;
  const tagNow = tag && lib.tags.includes(tag) ? tag : null;
  const items = kind
    ? listItems(lib, { kind, folder: folderNow, tag: tagNow })
    : tagNow ? listItems(lib, { tag: tagNow }).filter((i) => kinds.includes(i.kind)) : [];

  const kindLabel = (k: Kind) => k === 'mp3' ? `${KIND_ICON.mp3} ${t('음악')}` : k === 'ir' ? `${KIND_ICON.ir} IR` : 'NAM';

  const why = (reason: string) =>
    reason === 'tooLong' ? t('{n}초보다 짧은 파일을 골라 주세요.', { n: MAX_IR_SECONDS })
      : reason === 'silent' ? t('소리가 없는 파일이에요.')
      : reason === 'notNam' ? t('.nam 파일인지 확인해 주세요.')
      : reason === 'channels' ? t('이 NAM 파일은 쓸 수 없는 모양이에요 (입력이 1개인 모델만 돼요).')
      : reason === 'copy' ? t('저장 공간이 부족한지 확인해 주세요.')
      : reason === 'zip' ? t(ON_MAC ? '압축 파일(.zip)이에요. Finder에서 두 번 눌러 압축을 푼 뒤 안에 있는 파일을 골라 주세요.' : '압축 파일(.zip)이에요. 파일 앱에서 눌러 압축을 푼 뒤 안에 있는 파일을 골라 주세요.')
      : reason === 'pick' ? t('파일을 가져오지 못했어요. 다시 해 보고, 그래도 안 되면 파일을 다른 폴더로 옮긴 뒤 골라 주세요.')
      : reason === 'notSong' ? t('소리 파일이 아니거나 이 기기에서 못 여는 파일이에요. mp3, m4a, wav 파일로 골라 주세요.')
      : reason === 'locked' ? t('복사 방지가 걸린 노래라서 열 수 없어요. (애플 뮤직에서 받은 노래 등)')
      : kind === 'ir' ? t('WAV 파일인지 확인해 주세요.') : t('소리 파일인지 확인해 주세요.');

  const pressedAt = useRef(0); // '파일 넣기'를 마지막으로 누른 때
  const addFiles = async () => {
    if (!kind || busy) return;
    const twice = Date.now() - pressedAt.current < 1500;
    pressedAt.current = Date.now();
    const failed: string[] = [];
    let last: LibItem | null = null;
    let count = 0;
    try {
      const files = await pickFiles(PICK_TYPES[kind]);
      count = files.length;
      // 고르는 동안에는 버튼을 잠그지 않음: 창이 답 없이 사라져도 다시 누를 수 있게
      if (count) setBusy(true);
      for (const f of files) {
        // 모델·IR 사이트에서 받으면 .zip으로 묶여 있을 때가 많음
        const r = f.problem ? { ok: false as const, reason: 'pick', detail: f.problem }
          : /\.zip$/i.test(f.name) ? { ok: false as const, reason: 'zip' }
          : await importFile(kind, f, folderNow === 'all' ? null : folderNow);
        if (r.ok) last = r.item;
        else failed.push(`${f.name}: ${why(r.reason)}${'detail' in r && r.detail ? `\n(${t('자세히')}: ${r.detail})` : ''}`);
      }
    } catch (e) {
      // 버튼을 빨리 두 번 눌렀을 때: 창은 이미 열리는 중이니 실패가 아님 (한참 뒤에도 이 오류면 창이 막힌 것이라 알려 줌)
      if (twice && (e as { code?: string })?.code === 'ERR_PICKING_IN_PROGRESS') return;
      // 파일 고르는 창이 안 열리거나 고른 파일을 못 받아 옴: 아무 말 없이 끝나면 왜 안 되는지 알 수 없으니 꼭 알려 줌
      failed.push(`${why('pick')}\n(${t('자세히')}: ${e instanceof Error ? e.message : String(e)})`);
    } finally {
      setBusy(false);
    }
    if (failed.length) notify(t('파일을 넣지 못했어요'), failed.join('\n'));
    // 고르기 모드에서 하나만 넣었으면 바로 그것을 고름
    if (pick && last && count === 1) pick(last);
  };

  const submitPrompt = () => {
    if (!prompt) return;
    const v = prompt.value;
    if (prompt.mode === 'newFolder' && kind) {
      // id를 먼저 정해 두고 그 id로 만듦 (같은 이름 폴더가 있으면 그 폴더)
      const made = addFolder(lib, kind, v);
      if (made.id) {
        const id = made.id;
        update((l) => addFolder(l, kind, v, id).lib);
        setFolder(id);
      }
    } else if (prompt.mode === 'renameFolder' && folderNow !== 'all') {
      update((l) => renameFolder(l, folderNow, v));
    } else if (prompt.mode === 'newTag') {
      const made = addTag(lib, v).tag;
      if (made) {
        update((l) => addTag(l, v).lib);
        setTag(made);
      }
    } else if (prompt.mode === 'renameTag' && tagNow) {
      update((l) => renameTag(l, tagNow, v));
      setTag(null);
    }
    setPrompt(null);
  };

  const askRemoveFolder = () => {
    if (folderNow === 'all') return;
    notify(t('폴더를 지울까요?'), t('안의 파일은 지우지 않고 폴더 밖으로 꺼내요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('지우기'), style: 'destructive', onPress: () => { update((l) => removeFolder(l, folderNow)); setFolder('all'); } },
    ]);
  };
  const askRemoveTag = () => {
    if (!tagNow) return;
    notify(t('태그를 지울까요?'), t('파일은 그대로 두고 태그만 떼요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('지우기'), style: 'destructive', onPress: () => { update((l) => removeTag(l, tagNow)); setTag(null); } },
    ]);
  };
  const askRemoveItem = (it: LibItem) => {
    const used = tones.list.filter((x) => [x.rig.namA.id, x.rig.namB.id, x.rig.irId].includes(it.id)).map((x) => x.name);
    notify(t('파일을 지울까요?'), used.length ? `${it.name}\n⚠️ ${t('이 파일을 쓰는 내 톤: {names}', { names: used.join(', ') })}` : it.name, [
      { text: t('취소'), style: 'cancel' },
      { text: t('지우기'), style: 'destructive', onPress: () => { remove(it.id); setEditing(null); } },
    ]);
  };

  const startEdit = (it: LibItem) => {
    setEditing(editing === it.id ? null : it.id);
    setNameDraft(it.name);
    setTagDraft('');
  };

  const promptView = prompt && (
    <View style={s.row}>
      <CInput value={prompt.value} onChangeText={(value) => setPrompt({ ...prompt, value })} autoFocus style={s.grow}
        placeholder={prompt.mode.endsWith('Folder') ? t('폴더 이름') : t('태그 이름 (예: 곡 이름)')}
        onSubmitEditing={submitPrompt} returnKeyType="done" maxLength={80} />
      <CButton small label={t('확인')} onPress={submitPrompt} color={colors.green} />
      <CButton small label={t('취소')} onPress={() => setPrompt(null)} color={colors.card} />
    </View>
  );

  const tabs = [...kinds.map((k) => ({ id: k as Tab, label: kindLabel(k), icon: k === 'nam' && <AmpIcon /> })), { id: 'tags' as Tab, label: `🏷 ${t('태그')}`, icon: null }];
  return (
    <View>
      <CText style={s.note}>{t('한 번 넣은 파일은 앱을 껐다 켜도 남아 있어요.')}</CText>
      {tabs.length > 2 && <OptionChips options={tabs} value={tab} onChange={(v) => { setTab(v); setFolder('all'); setEditing(null); }} label={t('종류')} />}

      {kind && (
        <>
          <Label>{`📁 ${t('폴더')}`}</Label>
          <OptionChips options={[{ id: 'all', label: t('전체') }, ...folders.map((f) => ({ id: f.id, label: f.name }))]}
            value={folderNow} onChange={setFolder} label={t('폴더')} />
          <View style={s.row}>
            <CButton small label={`＋ ${t('파일 넣기')}`} onPress={addFiles} color={colors.yellow} disabled={busy} />
            <CButton small label={`📁 ${t('새 폴더')}`} onPress={() => setPrompt({ mode: 'newFolder', value: '' })} color={colors.card} />
            {folderNow !== 'all' && (
              <>
                <CButton small label={`✏️ ${t('폴더 이름')}`} color={colors.card}
                  onPress={() => setPrompt({ mode: 'renameFolder', value: folders.find((f) => f.id === folderNow)?.name ?? '' })} />
                <CButton small label={`🗑 ${t('폴더 지우기')}`} onPress={askRemoveFolder} color={colors.card} />
              </>
            )}
          </View>
          {prompt?.mode.endsWith('Folder') && promptView}
          {busy && <CText style={s.note}>{t('넣는 중…')}</CText>}
        </>
      )}

      {(lib.tags.length > 0 || tab === 'tags') && (
        <>
          <Label>{`🏷 ${t('태그')}`}</Label>
          <OptionChips options={[{ id: '', label: kind ? t('전체') : t('태그를 골라 주세요') }, ...lib.tags.map((x) => ({ id: x, label: `#${x}` }))]}
            value={tagNow ?? ''} onChange={(v) => setTag(v || null)} label={t('태그')} />
        </>
      )}
      {tab === 'tags' && (
        <>
          <View style={s.row}>
            <CButton small label={`＋ ${t('새 태그')}`} onPress={() => setPrompt({ mode: 'newTag', value: '' })} color={colors.yellow} />
            {tagNow && (
              <>
                <CButton small label={`✏️ ${t('태그 이름')}`} onPress={() => setPrompt({ mode: 'renameTag', value: tagNow })} color={colors.card} />
                <CButton small label={`🗑 ${t('태그 지우기')}`} onPress={askRemoveTag} color={colors.card} />
              </>
            )}
          </View>
          {prompt?.mode.endsWith('Tag') && promptView}
          {tagNow && (
            <View style={s.counts}>
              {kinds.map((k) => (
                <View key={k} style={s.count} accessible accessibilityLabel={`${kindLabel(k)} ${tagCounts(lib, tagNow)[k]}`}>
                  {k === 'nam' && <AmpIcon size={16} />}
                  <CText style={s.countText}>{`${k === 'nam' ? '' : `${KIND_ICON[k]} `}${tagCounts(lib, tagNow)[k]}`}</CText>
                </View>
              ))}
            </View>
          )}
          {!tagNow && <CText style={s.note}>{t('태그 하나에 음악·NAM·IR을 같이 묶을 수 있어요. 예: 곡 이름 태그를 달면 그 곡 연습에 쓴 파일이 한 번에 보여요.')}</CText>}
        </>
      )}

      <View style={{ marginTop: 10, gap: 10 }}>
        {kind && items.length === 0 && <CText style={s.note}>{t('아직 파일이 없어요. ＋ 파일 넣기를 눌러 주세요.')}</CText>}
        {items.map((it) => {
          const on = it.id === selectedId;
          const folderName = lib.folders.find((f) => f.id === it.folderId)?.name;
          const info = [
            tab === 'tags' ? kindLabel(it.kind) : null,
            folderName ? `📁 ${folderName}` : null,
            it.ms !== undefined ? `${it.ms}ms` : null,
            it.channels === 2 ? t('스테레오') : null,
            it.slimmable ? t('Lite용 작은 모델 있음') : null,
          ].filter(Boolean).join(' · ');
          return (
            <CrayonBox key={it.id} color={on ? colors.yellow : colors.card} shadow={on ? colors.green : colors.inkSoft}>
              <Pressable onPress={pick ? () => pick(it) : () => startEdit(it)} accessibilityRole="button"
                accessibilityLabel={pick ? t('{name} 고르기', { name: it.name }) : it.name}>
                <CText bold style={s.name} numberOfLines={2}>{on ? '✅ ' : ''}{it.name}</CText>
                {!!info && (
                  <View style={s.count}>
                    {tab === 'tags' && it.kind === 'nam' && <AmpIcon size={16} />}
                    <CText style={[s.info, { flexShrink: 1 }]}>{info}</CText>
                  </View>
                )}
                {it.tags.length > 0 && <CText style={s.tags}>{it.tags.map((x) => `#${x}`).join('  ')}</CText>}
              </Pressable>
              <View style={[s.row, { marginTop: 6 }]}>
                {pick && <CButton small label={`✓ ${t('고르기')}`} onPress={() => pick(it)} color={colors.green} />}
                <CButton small label={editing === it.id ? t('닫기') : `✏️ ${t('편집')}`} onPress={() => startEdit(it)} color={colors.card} />
              </View>
              {editing === it.id && (
                <View style={{ marginTop: 8 }}>
                  <Label>{t('이름')}</Label>
                  <View style={s.row}>
                    <CInput value={nameDraft} onChangeText={setNameDraft} style={s.grow} maxLength={80}
                      onSubmitEditing={() => update((l) => renameItem(l, it.id, nameDraft))} />
                    <CButton small label={t('저장')} onPress={() => update((l) => renameItem(l, it.id, nameDraft))} color={colors.green} />
                  </View>
                  <Label>{`📁 ${t('폴더')}`}</Label>
                  <OptionChips options={[{ id: '', label: t('폴더 밖') }, ...foldersOf(lib, it.kind).map((f) => ({ id: f.id, label: f.name }))]}
                    value={it.folderId ?? ''} onChange={(v) => update((l) => moveItem(l, it.id, v || null))} label={t('폴더')} />
                  <Label>{`🏷 ${t('태그')} (${t('여러 개 가능')})`}</Label>
                  <View style={s.row}>
                    {lib.tags.map((x) => {
                      const has = it.tags.includes(x);
                      return (
                        <CButton key={x} small label={`${has ? '✓ ' : ''}#${x}`} color={has ? colors.sky : colors.card}
                          onPress={() => update((l) => toggleItemTag(l, it.id, x))} accessibilityLabel={`#${x}`} />
                      );
                    })}
                  </View>
                  <View style={s.row}>
                    <CInput value={tagDraft} onChangeText={setTagDraft} style={s.grow} maxLength={30} placeholder={t('새 태그 (예: 곡 이름)')}
                      onSubmitEditing={() => { update((l) => toggleItemTag(l, it.id, tagDraft)); setTagDraft(''); }} />
                    <CButton small label={`＋ ${t('달기')}`} onPress={() => { update((l) => toggleItemTag(l, it.id, tagDraft)); setTagDraft(''); }}
                      color={colors.yellow} disabled={!tagDraft.trim()} />
                  </View>
                  <CButton small label={`🗑 ${t('파일 지우기')}`} onPress={() => askRemoveItem(it)} color={colors.card} style={{ marginTop: 8, alignSelf: 'flex-start' }} />
                </View>
              )}
            </CrayonBox>
          );
        })}
      </View>

      {kind === 'nam' && <CText style={s.note}>{t('NAM 파일(.nam)은 TONE3000 같은 공유 사이트에서 받을 수 있어요. 쓸 권리가 있는 파일만 써 주세요.')}</CText>}
      {kind === 'ir' && <CText style={s.note}>{t('IR 파일(.wav)은 앰프·캐비닛 회사나 IR 공유 사이트에서 받을 수 있어요. 쓸 권리가 있는 파일만 써 주세요.')}</CText>}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginTop: 6 },
  grow: { flexGrow: 1, flexBasis: 160 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 8 },
  name: { fontSize: 19 },
  counts: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 8 },
  count: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  countText: { fontSize: 15, color: colors.inkSoft },
  info: { fontSize: 15, color: colors.inkSoft, marginTop: 2 },
  tags: { fontSize: 15, color: colors.blue, marginTop: 2 },
});
