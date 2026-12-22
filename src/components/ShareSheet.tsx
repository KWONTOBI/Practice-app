// 1.1 나눔: 목표 하나 나누기·관리 시트 (GoalsScreen 이 나눔 스위치가 켜졌을 때만 띄움)
// - 아직 안 나눔·올리는 중: 나눔 준비(게이트)가 끝났으면 미리 보기 → 공개 범위 → [📤 올리기]
// - 나눔 끝(shared)·새 녹음(stale): 좋아요 수, 공개 범위 바꾸기, 나눔 그만하기, 새 녹음으로 바꾸기
// 이 시트는 닫혀도 화면에 붙어 있어서, 올리는 중에 닫았다 열어도 "올리는 중" 상태가 이어짐
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { SharingGate } from './SharingGate';
import { CButton, CText, Label, OptionChips } from './crayon';
import { useDialog } from '../dialog';
import { useI18n } from '../i18n/I18nProvider';
import { msg } from '../i18n/fill';
import type { Msg } from '../i18n/messages';
import type { Translate } from '../i18n/fill';
import { useAuth } from '../auth/AuthProvider';
import { useShare } from '../sharing/ShareProvider';
import { changeAudience, deletePost, getMyPostStats, sharePost, type MyPostStat, type Team } from '../sharing/api';
import { allowedChoices, applyServerStats, canManageShare, defaultChoice, goalShareState, type ShareVisibility } from '../sharing/rules';
import { serverErrorCode, sharingErrorMessage } from '../sharing/errors';
import { describeGoal, type Goal, type GoalShare } from '../goals';
import { formatDuration } from '../practice';
import { colors } from '../theme';

const ICONS: Record<ShareVisibility, string> = { '친구만': '👥', '우리팀만': '🎺', '모두': '🌏' };
const ABOUT: Record<ShareVisibility, Msg> = {
  '친구만': msg('친구가 된 사람만 들을 수 있어요'),
  '우리팀만': msg('고른 팀의 팀원만 들을 수 있어요'),
  '모두': msg('로그인한 모든 이용자가 들을 수 있어요'),
};

/** 공개 범위 글자: 아이콘 + 글자 (색만으로 구분하지 않게) 예: "👥 친구만" */
export function audienceLabel(v: ShareVisibility, t: Translate): string {
  return `${ICONS[v]} ${t(v)}`;
}

/** share 를 뺀 목표 */
function withoutShare(g: Goal): Goal {
  const rest = { ...g };
  delete rest.share;
  return rest;
}

/** 나눈 글 지우기. 이미 없으면(not_found) 지운 것으로 봄 */
async function removePost(postId: string): Promise<void> {
  try {
    await deletePost(postId);
  } catch (e) {
    if (serverErrorCode(e) !== 'not_found') throw e;
  }
}

/** 우리팀만일 때 실제로 보낼 팀: 1개면 그 팀, 여러 개면 고른 팀(없으면 null) */
function pickTeam(choice: ShareVisibility, teams: Team[], picked: string | null): string | null {
  if (choice !== '우리팀만') return null;
  if (teams.length === 1) return teams[0].id;
  return teams.some((x) => x.id === picked) ? picked : null;
}

export function ShareSheet({ visible, goal, onClose, onSaved }: {
  visible: boolean; goal: Goal | null; onClose: () => void; onSaved: (g: Goal) => void;
}) {
  const { t } = useI18n();
  const { showDialog, dialogView } = useDialog();
  const auth = useAuth();
  const sharing = useShare();
  const userId = auth.userId;
  // 목표 id → 올리기·바꾸기 같은 일을 하는 중 (시트를 닫아도 남음, 버튼 잠금용)
  const [busy, setBusy] = useState<Record<string, true>>({});
  const busyRef = useRef(new Set<string>());
  // 목표 id → 마지막 실패 문장 (시트를 다시 열면 보여 줌)
  const [errors, setErrors] = useState<Record<string, Msg>>({});
  // 지금 열려 있는 목표 (일이 끝났을 때 시트가 닫혀 있으면 알림창을 안 띄움)
  const openId = useRef<string | null>(null);
  useEffect(() => { openId.current = visible && goal ? goal.id : null; });
  // 관리 화면의 좋아요·싫어요 수 (게이트 ready일 때만 불러옴)
  const [stat, setStat] = useState<{ postId: string; stat: MyPostStat } | null>(null);

  const state = goal ? goalShareState(goal, userId) : 'none';
  const manage = !!goal && (state === 'shared' || state === 'stale') && canManageShare(goal, userId);
  const postId = manage && goal?.share ? goal.share.postId : null;
  const gateReady = sharing.gate === 'ready';

  // 관리 화면을 열면 내 글 상태를 한 번 불러옴. 서버에 없으면(지워진 글) 폰에서도 나눔 기록을 뺌
  const goalRef = useRef(goal);
  const savedRef = useRef(onSaved);
  useEffect(() => { goalRef.current = goal; savedRef.current = onSaved; });
  useEffect(() => {
    if (!visible || !postId || !gateReady) return;
    let cancelled = false;
    getMyPostStats([postId]).then((all) => {
      if (cancelled) return;
      const st = all[postId];
      if (st) return setStat({ postId, stat: st });
      const g = goalRef.current;
      if (g?.share?.postId === postId && !busyRef.current.has(g.id)) savedRef.current(applyServerStats(g, undefined));
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [visible, postId, gateReady]);

  /** 목표 하나에 대한 일 하나: 잠그고 → 실행 → 실패하면 문장 남기고 (시트가 열려 있으면) 알림창 */
  const run = async (id: string, job: () => Promise<void>, failTitle?: Msg) => {
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusy((b) => ({ ...b, [id]: true }));
    setErrors((e) => { const n = { ...e }; delete n[id]; return n; });
    try {
      await job();
    } catch (e) {
      const m = sharingErrorMessage(e);
      setErrors((x) => ({ ...x, [id]: m }));
      if (openId.current === id) {
        if (failTitle) showDialog(t(failTitle), t(m));
        else showDialog(t(m));
      }
    } finally {
      busyRef.current.delete(id);
      setBusy((b) => { const n = { ...b }; delete n[id]; return n; });
    }
  };

  /** 올리기 (처음·이어서·새 녹음으로 바꾸기 모두). 자동 재시도 없음 */
  const upload = (g: Goal, choice: ShareVisibility, teamId: string | null) => run(g.id, async () => {
    if (!userId) throw new Error('not_signed_in');
    const uri = g.recordingUri;
    if (!uri) throw new Error('recording_missing');
    const old = g.share && g.share.ownerId === userId ? g.share : null;
    let base = g;
    // 이미 나눈 글(새 녹음으로 바꾸기)이나, 녹음이 바뀐 뒤의 초안은 먼저 지움 → 새 녹음이 확실히 올라감
    if (old && (old.status === 'ready' || old.recordingUri !== uri)) {
      await removePost(old.postId);
      base = withoutShare(g);
      onSaved(base);
    }
    const sharedAt = new Date().toISOString();
    const share = (postId: string, status: GoalShare['status']): GoalShare => ({
      postId, ownerId: userId, visibility: choice, teamId, recordingUri: uri, status, sharedAt,
    });
    let result: { postId: string };
    try {
      result = await sharePost(withoutShare(g), choice, teamId, {
        onCreated: (id) => onSaved({ ...base, share: share(id, 'uploading') }),
      });
    } catch (e) {
      // 이어서 올리기인데 서버에서는 이미 다 올라간 경우 (올린 뒤 앱이 꺼졌을 때): 서버 상태를 따라감
      if (old && old.status === 'uploading' && old.recordingUri === uri && serverErrorCode(e) === 'already_shared') {
        const st = (await getMyPostStats([old.postId]).catch(() => ({} as Record<string, MyPostStat>)))[old.postId];
        if (st?.status === 'ready') {
          const done = applyServerStats(g, st);
          onSaved({ ...done, visibility: done.share?.visibility ?? g.visibility });
          return;
        }
      }
      throw e;
    }
    onSaved({ ...base, visibility: choice, share: share(result.postId, 'ready') });
    if (openId.current === g.id) showDialog(t('🎉 나눴어요! 🌏 함께 탭에서 볼 수 있어요'));
  }, msg('올리지 못했어요'));

  const changeRange = (g: Goal, choice: ShareVisibility, teamId: string | null) => run(g.id, async () => {
    const s = g.share;
    if (!s) return;
    await changeAudience(s.postId, choice, teamId);
    onSaved({ ...g, visibility: choice, share: { ...s, visibility: choice, teamId } });
  });

  const stopSharing = (g: Goal) => showDialog(t('나눔을 그만할까요?'), t('서버에 올린 녹음과 받은 좋아요·싫어요가 지워져요. 폰의 목표와 녹음은 그대로예요.'), [
    { text: t('취소'), style: 'cancel' },
    { text: t('그만하기'), style: 'destructive', onPress: () => {
      void run(g.id, async () => {
        const s = g.share;
        if (!s) return;
        await removePost(s.postId);
        onSaved(withoutShare(g));
        if (openId.current === g.id) onClose();
      });
    } },
  ]);

  const replaceRecording = (g: Goal) => showDialog(t('녹음을 새로 했어요. 새 녹음으로 바꿀까요?'), t('좋아요·싫어요는 처음부터 다시 시작해요.'), [
    { text: t('취소'), style: 'cancel' },
    { text: t('🔄 새 녹음으로 바꾸기'), onPress: () => {
      const s = g.share;
      if (s) void upload(g, s.visibility, s.teamId);
    } },
  ]);

  const minor = sharing.status?.minor ?? false;
  const isBusy = !!goal && !!busy[goal.id];
  const error = goal ? errors[goal.id] ?? null : null;
  const stats = stat && goal?.share && stat.postId === goal.share.postId && gateReady ? stat.stat : null;

  let body = null;
  if (goal && manage) {
    body = (
      <ManagePanel goal={goal} stale={state === 'stale'} stats={stats} busy={isBusy} error={error} minor={minor} teams={sharing.teams}
        onChange={(c, team) => changeRange(goal, c, team)} onStop={() => stopSharing(goal)}
        replaceButton={(
          // 새로 올리려면 나눔 준비가 끝나야 함 → 아니면 그 자리에 준비 단계
          <SharingGate notify={showDialog} compact onLater={onClose}>
            <CButton label={t('🔄 새 녹음으로 바꾸기')} color={colors.yellow} disabled={isBusy} onPress={() => replaceRecording(goal)} />
          </SharingGate>
        )} />
    );
  } else if (goal) {
    body = (
      <SharingGate notify={showDialog} compact onLater={onClose}>
        <ShareForm goal={goal} resume={state === 'uploading'} busy={isBusy} error={error} minor={minor} teams={sharing.teams}
          onUpload={(c, team) => upload(goal, c, team)} />
      </SharingGate>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={manage ? t('나눈 목표예요') : t('📤 연습 나누기')} overlay={dialogView}>
      {body}
    </Sheet>
  );
}

/** 공개 범위 칩 + (우리팀만이면) 팀 고르기 */
function AudiencePicker({ choice, onChoice, team, onTeam, minor, teams }: {
  choice: ShareVisibility; onChoice: (c: ShareVisibility) => void; team: string | null; onTeam: (id: string) => void;
  minor: boolean; teams: Team[];
}) {
  const { t } = useI18n();
  const allowed = allowedChoices(minor);
  return (
    <View>
      <Label>{t('누구에게 보여 줄까요?')}</Label>
      <OptionChips options={allowed.map((c) => ({ id: c, label: audienceLabel(c, t) }))} value={choice} onChange={onChoice}
        label={t('공개 범위')} />
      <CText style={s.note}>{t(ABOUT[choice])}</CText>
      {minor && <CText style={s.note}>{t('만 14세 미만은 "모두"를 고를 수 없어요')}</CText>}
      {choice === '우리팀만' && teams.length === 0 && (
        <CText style={s.warn}>{t('아직 팀이 없어요. 🌏 함께 탭 → 🎺 팀에서 만들거나 초대 코드로 들어가 주세요.')}</CText>
      )}
      {choice === '우리팀만' && teams.length === 1 && <CText bold style={s.note}>{`🎺 ${teams[0].name}`}</CText>}
      {choice === '우리팀만' && teams.length > 1 && (
        <>
          <Label>{t('어느 팀에 보여 줄까요?')}</Label>
          <OptionChips options={teams.map((x) => ({ id: x.id, label: `🎺 ${x.name}` }))} value={team ?? ''} onChange={onTeam}
            label={t('어느 팀에 보여 줄까요?')} />
        </>
      )}
    </View>
  );
}

/** 처음 나누기·이어서 올리기 화면 */
function ShareForm({ goal, resume, busy, error, minor, teams, onUpload }: {
  goal: Goal; resume: boolean; busy: boolean; error: Msg | null; minor: boolean; teams: Team[];
  onUpload: (c: ShareVisibility, teamId: string | null) => void;
}) {
  const { t, tx } = useI18n();
  const allowed = allowedChoices(minor);
  // 이어서 올리기면 지난번에 고른 범위·팀, 처음이면 목표의 공개 범위에서
  const prev = goal.share && allowed.includes(goal.share.visibility) ? goal.share : null;
  const [choice, setChoice] = useState<ShareVisibility>(prev ? prev.visibility : defaultChoice(goal.visibility, minor));
  const [team, setTeam] = useState<string | null>(prev?.teamId ?? null);
  const teamId = pickTeam(choice, teams, team);
  const desc = describeGoal(goal.type, goal.details, t);
  const sec = goal.recordingSec;
  return (
    <View>
      <View style={s.preview}>
        <CText bold style={s.title}>{goal.title}</CText>
        {!!desc && <CText style={s.desc}>{desc}</CText>}
        <CText style={s.meta}>
          {[tx(goal.instrument), tx(goal.type), t('{date} 연습', { date: goal.date }), sec ? `🎙 ${formatDuration(sec)}` : ''].filter(Boolean).join(' · ')}
        </CText>
      </View>
      <AudiencePicker choice={choice} onChoice={setChoice} team={team} onTeam={setTeam} minor={minor} teams={teams} />
      <CText style={s.privacy}>🔒 {t('녹음과 제목에 이름·학교·연락처를 넣지 마세요.')}</CText>
      {!!error && !busy && <CText style={s.warn}>{`${t('올리지 못했어요')}: ${t(error)}`}</CText>}
      {busy ? (
        <View style={s.busyRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink} />
          <CText style={s.busyText}>{t('올리는 중… 앱을 켜 둔 채로 기다려 주세요')}</CText>
        </View>
      ) : (
        <CButton label={resume ? t('⚠️ 이어서 올리기') : t('📤 올리기')} color={colors.green}
          disabled={!goal.recordingUri || (choice === '우리팀만' && !teamId)} onPress={() => onUpload(choice, teamId)} />
      )}
    </View>
  );
}

/** 나눈 목표 관리 화면 */
function ManagePanel({ goal, stale, stats, busy, error, minor, teams, onChange, onStop, replaceButton }: {
  goal: Goal; stale: boolean; stats: MyPostStat | null; busy: boolean; error: Msg | null; minor: boolean; teams: Team[];
  onChange: (c: ShareVisibility, teamId: string | null) => void; onStop: () => void; replaceButton: ReactNode;
}) {
  const { t } = useI18n();
  const share = goal.share!;
  const [editing, setEditing] = useState(false);
  const allowed = allowedChoices(minor);
  const [choice, setChoice] = useState<ShareVisibility>(allowed.includes(share.visibility) ? share.visibility : allowed[0]);
  const [team, setTeam] = useState<string | null>(share.teamId);
  const teamId = pickTeam(choice, teams, team);
  const teamName = share.teamId ? teams.find((x) => x.id === share.teamId)?.name : undefined;
  return (
    <View>
      <CText bold style={s.title}>{goal.title}</CText>
      {stats && <CText bold style={s.h2}>🌏 {t('나눈 연습 관리 (좋아요 {n}개)', { n: stats.likeCount })}</CText>}
      {stats && <CText style={s.note}>{t('👍 {likes} · 👎 {dislikes} (👎는 나만 보여요)', { likes: stats.likeCount, dislikes: stats.dislikeCount })}</CText>}
      {stats?.hidden && <CText style={s.warn}>{t('🙈 신고가 여러 번 들어와 잠시 숨겨졌어요. 운영자가 24시간 안에 확인할게요.')}</CText>}
      <CText style={s.meta}>
        {`${t('공개 범위')}: ${audienceLabel(share.visibility, t)}${share.visibility === '우리팀만' && teamName ? ` (${teamName})` : ''}`}
      </CText>
      {!!error && !busy && <CText style={s.warn}>{t(error)}</CText>}
      {busy && (
        <View style={s.busyRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink} />
          {stale && <CText style={s.busyText}>{t('올리는 중… 앱을 켜 둔 채로 기다려 주세요')}</CText>}
        </View>
      )}
      {stale && (
        <View style={s.block}>
          <CText style={s.warn}>{t('녹음을 새로 했어요. 새 녹음으로 바꿀까요?')}</CText>
          <CText style={s.note}>{t('좋아요·싫어요는 처음부터 다시 시작해요.')}</CText>
          {replaceButton}
        </View>
      )}
      {editing ? (
        <View style={s.block}>
          <AudiencePicker choice={choice} onChoice={setChoice} team={team} onTeam={setTeam} minor={minor} teams={teams} />
          <View style={s.row}>
            <CButton small label={t('저장')} color={colors.green} disabled={busy || (choice === '우리팀만' && !teamId)}
              onPress={() => { onChange(choice, teamId); setEditing(false); }} />
            <CButton small label={t('취소')} color={colors.card} onPress={() => setEditing(false)} />
          </View>
        </View>
      ) : (
        <View style={s.row}>
          <CButton small label={`🌏 ${t('공개 범위 바꾸기')}`} color={colors.sky} disabled={busy} onPress={() => setEditing(true)} />
          <CButton small label={`🗑 ${t('나눔 그만하기')}`} color={colors.card} disabled={busy} onPress={onStop} />
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  preview: { borderWidth: 2, borderColor: colors.ink, borderStyle: 'dashed', borderRadius: 14, padding: 12, marginBottom: 12, backgroundColor: colors.card },
  title: { fontSize: 22, lineHeight: 26 },
  h2: { fontSize: 20, marginTop: 8 },
  desc: { fontSize: 18, marginTop: 2 },
  meta: { fontSize: 16, color: colors.inkSoft, marginTop: 4 },
  note: { fontSize: 16, color: colors.inkSoft, marginTop: 4 },
  warn: { fontSize: 16, color: colors.red, marginTop: 6 },
  privacy: { fontSize: 16, marginTop: 12, marginBottom: 12 },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 10 },
  busyText: { fontSize: 16, flexShrink: 1 },
  block: { marginTop: 12 },
  row: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
});
