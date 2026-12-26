// 내 계정 창 안에서 펼치는 "이모지·사진 고르기" 칸: 이모지 100개 또는 사진 한 장 + 누구에게 보일지
// 만 14세 미만: 이모지는 나만·우리팀만, 사진은 나만 (서버도 같은 규칙으로 막음)
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { AVATAR_EMOJI, avatarAudiences, shownOf, type AvatarAudience, type Picture } from '../avatar/avatar';
import { useAvatars } from '../avatar/AvatarProvider';
import { pickPhoto } from '../avatar/pickPhoto';
import { visibilityName } from '../goals';
import { msg, type Translate } from '../i18n/fill';
import { useI18n } from '../i18n/I18nProvider';
import type { Msg } from '../i18n/messages';
import { avatarErrorMessage } from '../sharing/errors';
import { useShare } from '../sharing/ShareProvider';
import { colors, crayonPalette, wobbly } from '../theme';
import { AvatarPic } from './Avatar';
import { CButton, CText, Label, OptionChips } from './crayon';
import { PickChips } from './FeedCard';
import type { Notify } from './SharingGate';

const ICONS: Record<AvatarAudience, string> = { 나만: '🔒', 우리팀만: '🎺', 모두: '🌏' };
const ABOUT: Record<AvatarAudience, Msg> = {
  나만: msg('이 기기에만 저장돼요. 다른 사람에게는 안 보여요'),
  우리팀만: msg('나와 같은 팀에 있는 사람에게만 보여요'),
  모두: msg('응원 기능을 쓰는 모든 사람에게 보여요'),
};
/** 공개 범위 라벨: 아이콘 + 글자 */
export const audienceName = (a: AvatarAudience, t: Translate) => `${ICONS[a]} ${t(visibilityName(a))}`;

export function AvatarEditor({ notify, onDone }: { notify: Notify; onDone: () => void }) {
  const { t } = useI18n();
  const share = useShare();
  const { mine, save, remove } = useAvatars();
  const minor = share.status?.minor ?? true; // 모르면 조심해서 만 14세 미만 기준
  const [picture, setPicture] = useState<Picture | null>(mine?.picture ?? null);
  const [audience, setAudience] = useState<AvatarAudience>(mine?.audience ?? '나만'); // 처음엔 가장 좁은 범위
  const [group, setGroup] = useState(() => {
    const at = AVATAR_EMOJI.findIndex((g) => mine?.picture && 'emoji' in mine.picture && g.items.includes(mine.picture.emoji));
    return Math.max(0, at);
  });
  const [busy, setBusy] = useState(false);

  const isPhoto = !!picture && 'photo' in picture;
  const choices = avatarAudiences(minor, isPhoto);
  const to = choices.includes(audience) ? audience : choices[0];

  /** 버튼 잠금 + 오류 안내 */
  const run = async (work: () => Promise<boolean>) => {
    if (busy) return;
    setBusy(true);
    try {
      if (await work()) onDone();
    } catch (e) {
      notify(t(avatarErrorMessage(e)));
    } finally {
      setBusy(false);
    }
  };
  const choosePhoto = () => void run(async () => {
    const photo = await pickPhoto();
    if (photo) setPicture({ photo });
    return false;
  });
  const confirmRemove = () => {
    notify(t('이모지·사진을 지울까요?'), t('닉네임 옆이 👤로 돌아가요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('지우기'), style: 'destructive', onPress: () => void run(async () => { await remove(); return true; }) },
    ]);
  };

  return (
    <View style={s.panel}>
      <View style={s.head}>
        <AvatarPic shown={picture ? shownOf(picture) : null} size={72} />
        <View style={s.headBtns}>
          <CButton small label={t('📷 사진 고르기')} color={colors.sky} disabled={busy} onPress={choosePhoto} />
          {mine && <CButton small label={t('지우기')} color={colors.card} disabled={busy} onPress={confirmRemove} />}
        </View>
      </View>

      <Label section>{t('이모지 고르기')}</Label>
      <OptionChips wrap options={AVATAR_EMOJI.map((g, i) => ({ id: i, label: t(g.label) }))} value={group} onChange={setGroup} label={t('이모지 고르기')} />
      <View style={s.grid} accessibilityRole="radiogroup" accessibilityLabel={t('이모지 고르기')}>
        {AVATAR_EMOJI[group].items.map((e, i) => {
          const on = !!picture && 'emoji' in picture && picture.emoji === e;
          return (
            <Pressable key={e} onPress={() => setPicture({ emoji: e })} disabled={busy} accessibilityRole="radio" accessibilityLabel={e}
              accessibilityState={{ selected: on, checked: on, disabled: busy }}
              style={({ pressed }) => [s.emoji, wobbly(i), on && s.emojiOn, on && { backgroundColor: crayonPalette[group % crayonPalette.length] },
                pressed && s.pressed]}>
              <CText style={s.emojiText}>{e}</CText>
            </Pressable>
          );
        })}
      </View>

      <Label section>{t('누구에게 보일까요?')}</Label>
      <PickChips options={choices.map((a) => ({ id: a, label: audienceName(a, t) }))} value={to} onChange={setAudience} label={t('누구에게 보일까요?')} />
      <CText style={s.note}>{t(ABOUT[to])}</CText>
      {minor && <CText style={s.note}>{t('만 14세 미만은 사진을 "나만"으로만 쓸 수 있고, 이모지는 "우리팀만"까지 보여 줄 수 있어요.')}</CText>}
      {isPhoto && to !== '나만' && (
        <CText style={s.note}>{t('내가 써도 되는 사진만 올려 주세요. 얼굴 사진은 누가 볼지 한 번 더 생각해요. 사진에 담긴 찍은 장소는 지우고 올려요.')}</CText>
      )}

      <View style={s.row}>
        <CButton small label={t('저장')} color={colors.green} disabled={!picture || busy}
          onPress={() => void run(async () => { if (!picture) return false; await save(picture, to); return true; })} />
        <CButton small label={t('취소')} color={colors.card} disabled={busy} onPress={onDone} />
        {busy && <ActivityIndicator color={colors.ink} />}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  panel: { marginBottom: 14, padding: 10, borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed', borderRadius: 12 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
  headBtns: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  emoji: { width: 46, height: 46, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.hint, backgroundColor: colors.card },
  emojiOn: { borderWidth: 3, borderColor: colors.ink },
  emojiText: { fontSize: 26, lineHeight: 34 },
  note: { fontSize: 15, lineHeight: 19, color: colors.inkSoft, marginTop: 6 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8, marginTop: 12 },
  pressed: { transform: [{ scale: 0.95 }] },
});
