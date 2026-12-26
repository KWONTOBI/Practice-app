// 📣 응원 탭의 글 한 장: 누가 무엇을 연습했는지, 듣기, 좋아요·싫어요, ⋯ 메뉴
// - 남의 글 ⋯: 🚩 신고(이유 고르기) / 🚫 차단
// - 내 글 ⋯: 🌏 공개 범위 바꾸기 / 🗑 응원 그만받기. 내 글에는 반응 버튼 대신 개수 줄
// ⋯ 메뉴·신고 이유·공개 범위는 창을 새로 띄우지 않고 카드 안에서 펼침 (아이폰은 창 위에 창을 못 띄움)
// 약속 문서: supabase/SHARING.md §C.4~C.6
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { availableDislikes, type Reaction, type ReactionStats } from '../feedbackRule';
import { describeGoal } from '../goals';
import { useI18n } from '../i18n/I18nProvider';
import { useAvatars } from '../avatar/AvatarProvider';
import {
  allowedChoices, CONTACT_EMAIL, defaultChoice, fromServerVisibility, REPORT_REASONS, type FeedPost, type ReportReason, type ShareChoice,
  type ShareVisibility,
} from '../sharing/rules';
import { useShare } from '../sharing/ShareProvider';
import { colors, crayonPalette, wobbly } from '../theme';
import { CButton, CrayonBox, CText, Label } from './crayon';
import { UserAvatar } from './Avatar';
import type { PlayerState } from './GoalCard';
import { fmt, PlayerBar } from './PlayerBar';
import { audienceLabel } from './ShareSheet'; // 공개 범위 라벨: 아이콘 + 글자 (색만으로 구분하지 않게)

/** 고르기 칩 (여러 줄로 감김). 고른 칩은 굵은 글씨 + 진한 테두리 → 색을 못 봐도 구분됨 */
export function PickChips<T extends string>({ options, value, onChange, label }: {
  options: readonly { id: T; label: string }[]; value: T | null; onChange: (v: T) => void; label?: string;
}) {
  return (
    <View style={s.picks} accessibilityRole="radiogroup" accessibilityLabel={label}>
      {options.map((o, i) => {
        const on = o.id === value;
        return (
          <Pressable key={o.id} onPress={() => onChange(o.id)} accessibilityRole="radio" accessibilityState={{ selected: on, checked: on }}
            style={({ pressed }) => [s.pick, wobbly(i), on && s.pickOn, on && { backgroundColor: crayonPalette[i % crayonPalette.length] },
              pressed && s.pressed]}>
            <CText bold={on} style={s.pickText}>{o.label}</CText>
          </Pressable>
        );
      })}
    </View>
  );
}

/** 신고 이유 고르기 (그 자리에서 펼침). 글 신고·사람 신고가 같이 씀 */
export function ReportReasons({ busy, onSubmit, onCancel }: {
  busy: boolean; onSubmit: (r: ReportReason) => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const [reason, setReason] = useState<ReportReason | null>(null);
  return (
    <View style={s.panel}>
      <CText bold style={s.panelTitle}>{t('무엇이 문제인가요?')}</CText>
      <PickChips options={REPORT_REASONS.map((r) => ({ id: r.id, label: t(r.label) }))} value={reason} onChange={setReason}
        label={t('무엇이 문제인가요?')} />
      <View style={s.row}>
        <CButton small label={t('신고하기')} color={colors.red} textColor="#fff" disabled={!reason || busy}
          onPress={() => { if (reason) onSubmit(reason); }} />
        <CButton small label={t('취소')} color={colors.card} onPress={onCancel} />
      </View>
    </View>
  );
}

/** 좋아요·싫어요 버튼: 보통 크기(최소 44), 고르면 굵은 글씨 + 진한 테두리 */
function ReactButton({ label, on, disabled, onPress, a11yLabel, a11yHint, color }: {
  label: string; on: boolean; disabled: boolean; onPress: () => void; a11yLabel: string; a11yHint?: string; color: string;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={a11yLabel} accessibilityHint={a11yHint}
      accessibilityState={{ selected: on, disabled }}
      style={({ pressed }) => [s.react, wobbly(on ? 1 : 3), on && s.reactOn, on && { backgroundColor: color }, disabled && s.dim,
        pressed && s.pressed]}>
      <CText bold={on} style={s.reactText}>{label}</CText>
    </Pressable>
  );
}

/** 내 글 공개 범위 바꾸기 (그 자리에서 펼침). 팀은 2개 이상이면 고르고, 1개면 자동, 0개면 안내 */
function AudiencePanel({ post, busy, onSave, onCancel }: {
  post: FeedPost; busy: boolean; onSave: (choice: ShareChoice, teamId: string | null) => void; onCancel: () => void;
}) {
  const { t } = useI18n();
  const share = useShare();
  const minor = share.status?.minor ?? true; // 모르면 조심해서 만 14세 미만 기준
  const choices = allowedChoices(minor);
  const [choice, setChoice] = useState<ShareChoice>(() => defaultChoice(fromServerVisibility(post.visibility) ?? '나만', minor));
  const [picked, setPicked] = useState<string | null>(post.teamId);
  const teams = share.teams;
  const teamId = choice !== '우리팀만' ? null : teams.length === 1 ? teams[0].id : teams.some((tm) => tm.id === picked) ? picked : null;
  const ok = choice !== '우리팀만' || teamId !== null;
  return (
    <View style={s.panel}>
      <CText bold style={s.panelTitle}>{t('🌏 공개 범위')}</CText>
      <PickChips options={choices.map((c) => ({ id: c, label: audienceLabel(c, t) }))} value={choice} onChange={setChoice}
        label={t('🌏 공개 범위')} />
      {choice === '우리팀만' && teams.length === 0 && (
        <CText style={s.note}>{t('아직 팀이 없어요. 📣 응원 탭 → 🎺 팀에서 만들거나 초대 코드로 들어가 주세요.')}</CText>
      )}
      {choice === '우리팀만' && teams.length >= 2 && (
        <>
          <Label>{t('어느 팀에 보여 줄까요?')}</Label>
          <PickChips options={teams.map((tm) => ({ id: tm.id, label: `🎺 ${tm.name}` }))} value={teamId} onChange={setPicked}
            label={t('어느 팀에 보여 줄까요?')} />
        </>
      )}
      <View style={s.row}>
        <CButton small label={t('저장')} color={colors.green} disabled={!ok || busy} onPress={() => onSave(choice, teamId)} />
        <CButton small label={t('취소')} color={colors.card} onPress={onCancel} />
      </View>
    </View>
  );
}

type Panel = 'none' | 'menu' | 'report' | 'avatar' | 'audience';

export function FeedCard(p: {
  post: FeedPost; index: number;
  playing: boolean; // 이 글이 지금 고른(재생 중인) 글인가 → 재생 막대를 보여 줌
  player: PlayerState;
  onPlay: () => void; onSkip: (sec: number) => void; onRate: (r: number) => void;
  onReact: (next: Reaction | null) => void;
  onReport: (r: ReportReason) => void;
  onReportAvatar: (r: ReportReason) => Promise<boolean>; // 글쓴이의 이모지·사진 신고. 성공하면 true → 펼친 칸 닫기
  onBlock: () => void;
  onAudience: (choice: ShareVisibility, teamId: string | null) => Promise<boolean>; // 성공하면 true → 펼친 칸 닫기
  onStopSharing: () => void;
  stats: ReactionStats | null; busy: boolean;
}) {
  const { post, index } = p;
  const { t, tx } = useI18n();
  const { shownFor } = useAvatars();
  const [panel, setPanel] = useState<Panel>('none');
  const desc = describeGoal(post.goalType, post.details, t);
  const vis = fromServerVisibility(post.visibility);
  const meta = [
    tx(post.instrument), tx(post.goalType), t('{date} 연습', { date: post.practiceDate }),
    post.durationSec !== null ? `🎙 ${fmt(post.durationSec)}` : '',
  ].filter(Boolean).join(' · ');
  const who = [post.nickname ?? t('알 수 없는 사용자'), post.authorInstrument ? tx(post.authorInstrument) : ''].filter(Boolean).join(' · ');
  const liked = post.myReaction === 'like';
  const disliked = post.myReaction === 'dislike';
  // 같은 버튼을 다시 누르면 취소(null), 다른 버튼이면 바꾸기
  const press = (r: Reaction) => p.onReact(post.myReaction === r ? null : r);
  const saveAudience = async (choice: ShareChoice, teamId: string | null) => {
    if (choice === '나만') return p.onStopSharing(); // 글을 내리는 것과 같음 (받은 좋아요도 지워지니 먼저 물어봄)
    if (await p.onAudience(choice, teamId)) setPanel('none');
  };

  return (
    <CrayonBox tilt={index % 2 ? 0.5 : -0.5} shape={index} shadow={crayonPalette[index % crayonPalette.length]} style={s.card}>
      <View style={s.head}>
        <UserAvatar userId={post.authorId} size={30} />
        <CText style={s.who} numberOfLines={1}>{post.isMine ? `⭐ ${who}` : who}</CText>
        <Pressable onPress={() => setPanel(panel === 'none' ? 'menu' : 'none')} accessibilityRole="button"
          accessibilityLabel={post.isMine ? t('더 보기') : t('더 보기 (신고·차단)')} accessibilityState={{ expanded: panel !== 'none' }}
          hitSlop={6} style={({ pressed }) => [s.more, panel !== 'none' && s.moreOn, pressed && s.pressed]}>
          <CText bold style={s.moreText}>⋯</CText>
        </Pressable>
      </View>
      <CText bold style={s.title}>{post.title}</CText>
      {!!desc && <CText style={s.desc}>{desc}</CText>}
      <CText style={s.meta}>{meta}</CText>
      {vis && <CText style={s.meta}>{audienceLabel(vis, t)}{post.teamName ? ` · ${post.teamName}` : ''}</CText>}

      {panel === 'menu' && (
        <View style={s.panel}>
          {post.isMine ? (
            <View style={s.row}>
              <CButton small label={t('🌏 공개 범위')} color={colors.sky} onPress={() => setPanel('audience')} disabled={p.busy} />
              <CButton small label={t('🗑 응원 그만받기')} color={colors.card} disabled={p.busy}
                onPress={() => { setPanel('none'); p.onStopSharing(); }} />
            </View>
          ) : (
            <View style={s.row}>
              <CButton small label={t('🚩 신고')} color={colors.yellow} onPress={() => setPanel('report')} disabled={p.busy} />
              {shownFor(post.authorId) && (
                <CButton small label={t('🚩 이모지·사진 신고')} color={colors.card} onPress={() => setPanel('avatar')} disabled={p.busy} />
              )}
              <CButton small label={t('🚫 차단')} color={colors.card} disabled={p.busy}
                onPress={() => { setPanel('none'); p.onBlock(); }} />
            </View>
          )}
        </View>
      )}
      {panel === 'report' && !post.isMine && (
        <ReportReasons busy={p.busy} onSubmit={p.onReport} onCancel={() => setPanel('none')} />
      )}
      {panel === 'avatar' && !post.isMine && (
        <ReportReasons busy={p.busy} onCancel={() => setPanel('none')}
          onSubmit={(r) => { void p.onReportAvatar(r).then((ok) => { if (ok) setPanel('none'); }); }} />
      )}
      {panel === 'audience' && post.isMine && (
        <AudiencePanel post={post} busy={p.busy} onSave={saveAudience} onCancel={() => setPanel('none')} />
      )}

      {post.isMine ? (
        <>
          <CText style={s.counts}>
            {t('👍 {likes} · 👎 {dislikes} (👎는 나만 보여요)', { likes: post.likeCount, dislikes: post.dislikeCount ?? 0 })}
          </CText>
          {/* 숨겨진 이유는 여러 가지라 (신고·운영자·정지) 이유를 적지 않음 */}
          {post.hidden && <CText style={s.note}>{t('🙈 이 글은 지금 다른 사람에게 숨겨져 있어요. 문의: {email}', { email: CONTACT_EMAIL })}</CText>}
        </>
      ) : null}

      <View style={s.row}>
        {!p.playing && (
          <CButton label={`▶️ ${t('듣기')}`} color={colors.green} onPress={p.onPlay} accessibilityLabel={t('녹음 듣기')} />
        )}
        {!post.isMine && (
          <>
            <ReactButton label={`👍 ${t('좋아요 {n}', { n: post.likeCount })}`} on={liked} disabled={p.busy} color={colors.yellow}
              onPress={() => press('like')} a11yLabel={t('좋아요 {n}개', { n: post.likeCount })} />
            <ReactButton label={`👎 ${t('싫어요')}`} on={disliked} disabled={p.busy} color={colors.sky}
              onPress={() => press('dislike')} a11yLabel={t('싫어요')}
              a11yHint={p.stats ? t('남은 싫어요 {n}번', { n: availableDislikes(p.stats) }) : undefined} />
          </>
        )}
      </View>
      {p.playing && <PlayerBar {...p.player} onToggle={p.onPlay} onSkip={p.onSkip} onRate={p.onRate} />}
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  card: { marginBottom: 16 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  who: { flex: 1, fontSize: 16, color: colors.inkSoft },
  more: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent', borderRadius: 12 },
  moreOn: { borderColor: colors.ink },
  moreText: { fontSize: 24, lineHeight: 28 },
  title: { fontSize: 22, lineHeight: 26 },
  desc: { fontSize: 18, marginTop: 2 },
  meta: { fontSize: 15, color: colors.inkSoft, marginTop: 2 },
  counts: { fontSize: 17, marginTop: 8 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 6 },
  row: { flexDirection: 'row', gap: 8, marginTop: 10, flexWrap: 'wrap', alignItems: 'center' },
  panel: { marginTop: 10, padding: 10, borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed', borderRadius: 12 },
  panelTitle: { fontSize: 18 },
  picks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  pick: { maxWidth: '100%', minHeight: 44, paddingHorizontal: 12, paddingVertical: 4, justifyContent: 'center', borderWidth: 1.5, borderColor: colors.hint, backgroundColor: colors.card },
  pickOn: { borderWidth: 3, borderColor: colors.ink },
  pickText: { fontSize: 17 },
  react: { maxWidth: '100%', minHeight: 44, minWidth: 44, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center',
    borderWidth: 1.5, borderColor: colors.hint, backgroundColor: colors.card },
  reactOn: { borderWidth: 3, borderColor: colors.ink },
  reactText: { fontSize: 18 },
  dim: { opacity: 0.45 },
  pressed: { transform: [{ scale: 0.95 }] },
});
