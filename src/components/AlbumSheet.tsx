// 📖 도장 앨범: 받은 도장을 날짜순으로 붙여 둔 책 + 🤫 비밀 도감(숨은 도장을 하나라도 찾으면 보임) + 🥚 내 친구들(알에서 태어난 동물)
import { useState, type ComponentProps } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { Concert } from './Concert';
import { CButton, CrayonBox, CText } from './crayon';
import { FriendsPage } from './Friends';
import { STAMP_ART, STAMP_SIZE, StampFace } from './Stamp';
import { CHAMP_EVERY, HIDDEN_STAMPS, sectionDone, STAMP_SECTIONS, stampName, toNextChamp, type InkChoice, type StampAlbum, type StampBook, type StampSection } from '../stamps';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const PER_PAGE = 12;
/** 긴 한국어 이름이 '비/둘기'처럼 끊기지 않게 마지막 낱말 앞에서 줄바꿈 */
const twoLines = (name: string) => (/[가-힣]/.test(name) && name.length > 8 ? name.replace(/ (?=\S+$)/, '\n') : name);

export function AlbumSheet({ visible, onClose, album, book, ink, titleOf, reduceMotion, canPlay, onPlay, friends }: {
  visible: boolean; onClose: () => void; album: StampAlbum; book: StampBook; ink: InkChoice; titleOf: (goalId: string) => string | undefined; reduceMotion: boolean;
  canPlay: boolean; onPlay: () => void; // 녹음 중에는 공연 소리를 내지 않음
  friends: Omit<ComponentProps<typeof FriendsPage>, 'book'>;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<'album' | 'book' | 'friends'>('album');
  const [back, setBack] = useState(0); // 마지막 쪽에서 몇 쪽 앞인가 (새 도장이 있는 쪽이 먼저 보이게)
  const [show, setShow] = useState<StampSection | null>(null);
  const hasBook = Object.keys(book).length > 0;
  const total = album.items.length;
  const pages = Math.max(1, Math.ceil(total / PER_PAGE));
  const page = Math.max(0, pages - 1 - back);
  const items = album.items.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const left = toNextChamp(album);
  const close = () => { setShow(null); setTab('album'); setBack(0); onClose(); };

  return (
    <Sheet visible={visible} onClose={close} title={`📖 ${t('도장 앨범')}`}
      overlay={show && <Concert section={show} reduceMotion={reduceMotion} onClose={() => setShow(null)} />}>
      <CrayonBox color={colors.card} shadow={colors.yellow} style={{ marginTop: 8 }}>
        <CText style={s.center}>{t('지금까지 받은 도장')}</CText>
        <CText bold style={s.total}>{total}</CText>
        <View style={s.bar}><View style={[s.fill, { width: `${Math.max(0, 1 - left / CHAMP_EVERY) * 100}%` }]} /></View>
        <CText style={s.center}>👑 {t('다음 왕관 동물까지 {n}개 남았어요', { n: left })}</CText>
      </CrayonBox>

      <View style={s.tabs}>
        <CButton small label={`📖 ${t('모은 도장')}`} onPress={() => setTab('album')} color={tab === 'album' ? colors.yellow : colors.card} />
        {hasBook && <CButton small label={`🤫 ${t('비밀 도장 도감')}`} onPress={() => setTab('book')} color={tab === 'book' ? colors.yellow : colors.card} shape={2} />}
        <CButton small label={`🥚 ${t('내 친구들')}`} onPress={() => setTab('friends')} color={tab === 'friends' ? colors.yellow : colors.card} shape={3} />
      </View>

      {tab === 'friends' ? <FriendsPage {...friends} book={book} /> : tab === 'album' || !hasBook ? (
        <CrayonBox color={colors.card} shadow={colors.sky} style={{ marginTop: 14 }}>
          {total === 0 && <CText style={s.empty}>{t('아직 받은 도장이 없어요. 오늘 목표를 끝내고 첫 도장을 받아 보세요!')}</CText>}
          <View style={s.grid}>
            {Array.from({ length: PER_PAGE }, (_, i) => {
              const it = items[i];
              const title = it && titleOf(it.id);
              const name = it && it.kind !== 'dove' ? t(stampName(it.kind)) : '';
              return (
                <View key={it?.id ?? i} style={s.cell} accessible={!!it} accessibilityLabel={it && [it.day, name, title].filter(Boolean).join(' · ')}>
                  {it ? <View style={{ transform: [{ rotate: `${((i * 7) % 5) * 5 - 10}deg` }] }}><StampFace kind={it.kind} ink={it.ink} /></View> : <View style={s.slot} />}
                  <CText style={s.day}>{it ? it.day.slice(2).replaceAll('-', '.') : ' '}</CText>
                  <CText style={s.goal} numberOfLines={1}>{title ?? ' '}</CText>
                </View>
              );
            })}
          </View>
          {pages > 1 && (
            <View style={s.pager}>
              <CButton small label="◀" color={colors.card} onPress={() => setBack(back + 1)} disabled={page === 0} accessibilityLabel={t('이전 쪽')} />
              <CText bold>{page + 1} / {pages}</CText>
              <CButton small label="▶" color={colors.card} onPress={() => setBack(back - 1)} disabled={page === pages - 1} accessibilityLabel={t('다음 쪽')} />
            </View>
          )}
        </CrayonBox>
      ) : (
        <Book book={book} ink={ink} onShow={canPlay ? (x) => { onPlay(); setShow(x); } : undefined} />
      )}
    </Sheet>
  );
}

function Book({ book, ink, onShow }: { book: StampBook; ink: InkChoice; onShow?: (section: StampSection) => void }) {
  const { t } = useI18n();
  const left = HIDDEN_STAMPS.filter((x) => !book[x.kind]).length;
  return (
    <>
      {STAMP_SECTIONS.map((sec, i) => (
        <CrayonBox key={sec.id} color={colors.card} shadow={[colors.pink, colors.green, colors.orange, colors.purple, colors.sky][i]} style={{ marginTop: 14 }}>
          <CText bold style={s.section}>{t(sec.title)} {sec.stamps.filter((x) => book[x.kind]).length}/{sec.stamps.length}</CText>
          <View style={s.grid}>
            {sec.stamps.map(({ kind, name }) => {
              const got = book[kind];
              return (
                <View key={kind} style={s.cell} accessible accessibilityLabel={got ? `${t(name)} ×${got.n} · ${got.first}` : t('아직 못 찾은 도장')}>
                  {got ? <StampFace kind={kind} ink={ink} /> : (
                    <View style={s.slot}>
                      {/* 알에서 태어나는 동물은 그림자를 미리 보여 줌 */}
                      {sec.id === 'egg' && <Image source={STAMP_ART[kind]} style={s.shadow} resizeMode="contain" accessibilityIgnoresInvertColors />}
                      <CText bold style={s.q}>?</CText>
                    </View>
                  )}
                  <CText bold style={s.name}>{got ? twoLines(t(name)) : '???'}</CText>
                  <CText style={s.day}>{got ? `×${got.n}` : ' '}</CText>
                </View>
              );
            })}
          </View>
          {sectionDone(book, sec) && <CButton small label={`🎶 ${t('공연 보기')}`} onPress={() => onShow?.(sec)} disabled={!onShow} color={colors.yellow} style={{ alignSelf: 'center', marginTop: 8 }} />}
        </CrayonBox>
      ))}
      <CText style={s.empty}>{left > 0 ? t('아직 {n}개가 숨어 있어요. 언제 나올지는 비밀!', { n: left }) : t('숨은 도장을 모두 찾았어요! 대단해요 🎉')}</CText>
    </>
  );
}

const s = StyleSheet.create({
  center: { fontSize: 17, textAlign: 'center', color: colors.inkSoft },
  total: { fontSize: 40, lineHeight: 46, textAlign: 'center', color: colors.red },
  bar: { height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.paper, overflow: 'hidden', marginVertical: 8 },
  fill: { height: '100%', backgroundColor: colors.yellow },
  tabs: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 16, justifyContent: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', rowGap: 12, columnGap: 6 },
  cell: { width: 90, alignItems: 'center' },
  slot: { width: STAMP_SIZE, height: STAMP_SIZE, borderRadius: STAMP_SIZE / 2, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.hint, alignItems: 'center', justifyContent: 'center' },
  q: { fontSize: 34, lineHeight: 40, color: colors.hint },
  shadow: { position: 'absolute', width: 48, height: 40, tintColor: colors.ink, opacity: 0.25 },
  day: { fontSize: 14, lineHeight: 17, color: colors.inkSoft, marginTop: 3 },
  goal: { fontSize: 14, lineHeight: 17, maxWidth: 88 },
  name: { fontSize: 15, lineHeight: 17, textAlign: 'center', marginTop: 4 },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 16, marginTop: 12 },
  section: { fontSize: 20, textAlign: 'center', marginBottom: 12 },
  empty: { fontSize: 17, color: colors.inkSoft, textAlign: 'center', marginVertical: 12 },
});
