// 1.1 나눔: 목표 하나 나누기·관리 시트 (GoalsScreen 이 나눔 스위치가 켜졌을 때만 띄움)
// - 아직 안 나눔·올리는 중: 나눔 준비(게이트)가 끝났으면 미리 보기 → 공개 범위 → [📤 올리기]
// - 나눔 끝(shared)·새 녹음(stale): 좋아요 수, 공개 범위 바꾸기, 나눔 그만하기, 새 녹음으로 바꾸기
//   새 녹음으로 바꾸기는 옛 글을 먼저 지우지 않음: 새 글이 다 올라가는 순간 서버가 옛 글을 지움 (실패해도 옛 글은 그대로)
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
import { changeAudience, deletePost, getMyPostStats, myPostForGoal, sharePost, type MyPostStat, type Team } from '../sharing/api';
import { deleteGoalPost, relinkMissing } from '../sharing/goalPost';
import {
  allowedChoices, canManageShare, canShareGoalDate, CONTACT_EMAIL, defaultChoice, goalShareState, MAX_DURATION_SEC,
  relinkedShare, unshared, type ShareChoice, type ShareVisibility,
} from '../sharing/rules';
import { serverErrorCode, sharingErrorMessage } from '../sharing/errors';
import { describeGoal, visibilityName, type Goal, type GoalShare } from '../goals';
import { dayKey, formatDuration } from '../practice';
import { colors } from '../theme';

const ICONS: Record<ShareChoice | ShareVisibility, string> = { '나만': '🔒', '친구만': '👥', '우리팀만': '🎺', '모두': '🌏' };
const ABOUT: Record<ShareChoice, Msg> = {
  '나만': msg('이 기기에만 저장돼요. 다른 사람에게는 안 보여요'),
  '우리팀만': msg('고른 팀의 팀원만 들을 수 있어요'),
  '모두': msg('로그인한 모든 이용자가 들을 수 있어요'),
};

/** 공개 범위 글자: 아이콘 + 글자 (색만으로 구분하지 않게) 예: "🎺 우리팀만" */
export function audienceLabel(v: ShareChoice | ShareVisibility, t: Translate): string {
  return `${ICONS[v]} ${t(visibilityName(v))}`;
}

/** share 를 뺀 목표 */
function withoutShare(g: Goal): Goal {
  const rest = { ...g };
  delete rest.share;
  return rest;
}

/** 올리다 만 초안 지우기. 이미 없으면(not_found) 지운 것으로 봄 */
async function removePost(postId: string): Promise<void> {
  try {
    await deletePost(postId);
  } catch (e) {
    if (serverErrorCode(e) !== 'not_found') throw e;
  }
}

/** 우리팀만일 때 실제로 보낼 팀: 1개면 그 팀, 여러 개면 고른 팀(없으면 null) */
function pickTeam(choice: ShareChoice, teams: Team[], picked: string | null): string | null {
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

  // 시트를 열 때마다 나눔 상태를 새로 받음 (다른 기기에서 들어간 팀도 바로 고를 수 있게)
  const { refresh } = sharing;
  useEffect(() => {
    if (visible && gateReady) void refresh();
  }, [visible, gateReady, refresh]);

  // 관리 화면을 열면 내 글 상태를 한 번 불러옴. 폰이 아는 글이 서버에 없으면 이 목표로 서버에 있는 글을 찾아 다시 잇고,
  // 정말 없으면(지워진 글) 폰에서도 나눔 기록을 뺌
  const goalRef = useRef(goal);
  const savedRef = useRef(onSaved);
  useEffect(() => { goalRef.current = goal; savedRef.current = onSaved; });
  useEffect(() => {
    if (!visible || !postId || !gateReady) return;
    let cancelled = false;
    const mine = () => {
      const g = goalRef.current;
      return !cancelled && userId && g?.share?.postId === postId && !busyRef.current.has(g.id) ? g : null;
    };
    void (async () => {
      const st = (await getMyPostStats([postId]))[postId];
      if (cancelled) return;
      if (st) return setStat({ postId, stat: st });
      const asked = mine();
      if (!asked) return;
      const found = await myPostForGoal(asked.id);
      const g = mine();
      if (g && userId) savedRef.current(relinkMissing(g, found, userId));
    })().catch(() => {}); // 못 물어봤으면 그대로 두고 다음에
    return () => { cancelled = true; };
  }, [visible, postId, gateReady, userId]);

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
    // 고른 팀에서 나갔으면 서버에 묻기 전에 멈춤 (옛 글이 그대로 남게)
    if (choice === '우리팀만' && !sharing.teams.some((x) => x.id === teamId)) throw new Error('team_required');
    const old = g.share && g.share.ownerId === userId ? g.share : null;
    let base = g;
    // 이미 다 올라간 글이면 '바꾸기': 옛 글은 새 글이 다 올라간 뒤 서버가 지움 (그 전에 실패하면 옛 글이 그대로 남음)
    let replace = old?.status === 'ready';
    if (old && old.status === 'uploading' && old.recordingUri !== uri) {
      // 녹음이 바뀐 뒤의 초안: 서버가 예전 녹음 파일을 다시 쓰지 않게 먼저 지움.
      // 단, 서버에서는 이미 다 올라간 글이면(올린 뒤 앱이 꺼짐) 지우지 않고 바꾸기로
      const live = await myPostForGoal(g.id);
      if (live?.status === 'ready' && live.postId === old.postId) {
        base = { ...g, share: { ...old, status: 'ready' } };
        onSaved(base);
      } else {
        await removePost(old.postId);
        // 폰이 모르는 다른 초안이 서버에 있으면 그것도 지움 (예전 녹음 파일이 다시 쓰이지 않게)
        if (live?.status === 'uploading' && live.postId !== old.postId) await removePost(live.postId);
        base = withoutShare(g);
        onSaved(base);
      }
      replace = live?.status === 'ready';
    }
    const sharedAt = new Date().toISOString();
    const share = (postId: string, status: GoalShare['status']): GoalShare => ({
      postId, ownerId: userId, visibility: choice, teamId, recordingUri: uri, status, sharedAt,
    });
    let result: { postId: string };
    try {
      result = await sharePost(withoutShare(g), choice, teamId, {
        userId,
        replace,
        // 바꾸기 중에는 폰 기록을 옛 글에 그대로 둠 (실패하면 옛 글을 계속 관리할 수 있게)
        onCreated: replace ? undefined : (id) => onSaved({ ...base, share: share(id, 'uploading') }),
      });
    } catch (e) {
      // 서버에는 이 목표로 이미 다 올라간 글이 있음 (올린 뒤 앱이 꺼졌거나, 폰의 나눔 기록이 사라졌을 때): 그 글로 다시 이음
      if (!replace && serverErrorCode(e) === 'already_shared') {
        const found = await myPostForGoal(g.id).catch(() => null);
        if (found?.status === 'ready') {
          // 서버 글의 녹음이 지금 녹음이라고 단정하지 않음 → 다르면(모르면) [새 녹음으로 바꾸기]가 보임
          onSaved({ ...base, visibility: found.visibility, share: relinkedShare(found, userId, uri, old, sharedAt) });
          if (openId.current === g.id) showDialog(t('이미 올린 목표예요'));
          return;
        }
      }
      throw e;
    }
    onSaved({ ...base, visibility: choice, share: share(result.postId, 'ready') });
    if (openId.current === g.id) showDialog(t('🎉 올렸어요! 📣 응원 탭에서 볼 수 있어요'));
  }, msg('올리지 못했어요'));

  /** 다른 계정으로 나눈 목표면 먼저 물어봄 (그 계정의 나눔 기록을 이 계정 것으로 덮으니까) */
  const startUpload = (g: Goal, choice: ShareVisibility, teamId: string | null) => {
    if (g.share && userId && g.share.ownerId !== userId) {
      showDialog(t('다른 계정으로 올린 목표예요. 이 계정으로 새로 올릴까요?'), undefined, [
        { text: t('취소'), style: 'cancel' },
        { text: t('📤 올리기'), onPress: () => { void upload(g, choice, teamId); } },
      ]);
      return;
    }
    void upload(g, choice, teamId);
  };

  const changeRange = (g: Goal, choice: ShareVisibility, teamId: string | null) => run(g.id, async () => {
    const s = g.share;
    if (!s) return;
    await changeAudience(s.postId, choice, teamId);
    onSaved({ ...g, visibility: choice, share: { ...s, visibility: choice, teamId } });
  });

  const stopSharing = (g: Goal) => showDialog(t('응원을 그만 받을까요?'), t('서버에 올린 녹음과 받은 좋아요·싫어요가 지워져요. 폰의 목표와 녹음은 그대로예요.'), [
    { text: t('취소'), style: 'cancel' },
    { text: t('그만하기'), style: 'destructive', onPress: () => {
      void run(g.id, async () => {
        const s = g.share;
        if (!s) return;
        await deleteGoalPost({ remove: deletePost, find: myPostForGoal }, g.id, s.postId);
        onSaved(unshared(g));
        if (openId.current === g.id) onClose();
      });
    } },
  ]);

  const replaceRecording = (g: Goal) => showDialog(t('녹음을 새로 했어요. 새 녹음으로 바꿀까요?'),
    `${t('좋아요·싫어요는 처음부터 다시 시작해요.')}\n${t('새 녹음이 다 올라갈 때까지 예전 녹음이 그대로 보여요.')}`, [
    { text: t('취소'), style: 'cancel' },
    { text: t('🔄 새 녹음으로 바꾸기'), onPress: () => {
      const s = g.share;
      if (s) void upload(g, s.visibility, s.teamId);
    } },
  ]);

  // 아직 모르면 만 14세 미만으로 봄 ('모두'를 보여 주지 않게)
  const minor = sharing.status?.minor ?? true;
  // 공개 범위 바꾸기는 나눔 준비가 끝나고 서버 상태를 안 뒤에만 (미성년 여부를 알아야 하니까)
  const canEdit = gateReady && !!sharing.status;
  const isBusy = !!goal && !!busy[goal.id];
  const error = goal ? errors[goal.id] ?? null : null;
  const stats = stat && goal?.share && stat.postId === goal.share.postId && gateReady ? stat.stat : null;
  // 1년보다 오래된 목표는 새로 올릴 수 없음 (서버도 거절)
  const dateOk = !!goal && canShareGoalDate(goal.date, dayKey(new Date()));

  let body = null;
  if (goal && manage) {
    body = (
      <ManagePanel key={String(minor)} goal={goal} stale={state === 'stale' && dateOk} stats={stats} busy={isBusy} error={error}
        minor={minor} canEdit={canEdit} teams={sharing.teams}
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
        <ShareForm key={String(minor)} goal={goal} resume={state === 'uploading'} busy={isBusy} error={error} minor={minor}
          dateOk={dateOk} teams={sharing.teams} onUpload={(c, team) => startUpload(goal, c, team)} />
      </SharingGate>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={manage ? t('올린 목표예요') : t('📣 응원받기')} overlay={dialogView}>
      {body}
    </Sheet>
  );
}

/** 공개 범위 칩 + (우리팀만이면) 팀 고르기 */
function AudiencePicker({ choice, onChoice, team, onTeam, minor, teams }: {
  choice: ShareChoice; onChoice: (c: ShareChoice) => void; team: string | null; onTeam: (id: string) => void;
  minor: boolean; teams: Team[];
}) {
  const { t } = useI18n();
  const allowed = allowedChoices(minor);
  return (
    <View>
      <Label>{t('누구에게 보여 줄까요?')}</Label>
      <OptionChips wrap options={allowed.map((c) => ({ id: c, label: audienceLabel(c, t) }))} value={choice} onChange={onChoice}
        label={t('공개 범위')} />
      <CText style={s.note}>{t(ABOUT[choice])}</CText>
      {minor && <CText style={s.note}>{t('만 14세 미만은 "모두에게"를 고를 수 없어요')}</CText>}
      {choice === '우리팀만' && teams.length === 0 && (
        <CText style={s.warn}>{t('아직 팀이 없어요. 📣 응원 탭 → 🎺 팀에서 만들거나 초대 코드로 들어가 주세요.')}</CText>
      )}
      {choice === '우리팀만' && teams.length === 1 && <CText bold style={s.note}>{`🎺 ${teams[0].name}`}</CText>}
      {choice === '우리팀만' && teams.length > 1 && (
        <>
          <Label>{t('어느 팀에 보여 줄까요?')}</Label>
          <OptionChips wrap options={teams.map((x) => ({ id: x.id, label: `🎺 ${x.name}` }))} value={team ?? ''} onChange={onTeam}
            label={t('어느 팀에 보여 줄까요?')} />
        </>
      )}
    </View>
  );
}

/** 처음 나누기·이어서 올리기 화면 */
function ShareForm({ goal, resume, busy, error, minor, dateOk, teams, onUpload }: {
  goal: Goal; resume: boolean; busy: boolean; error: Msg | null; minor: boolean; dateOk: boolean; teams: Team[];
  onUpload: (c: ShareVisibility, teamId: string | null) => void;
}) {
  const { t, tx } = useI18n();
  // 이어서 올리기면 지난번에 고른 범위·팀, 처음이면 목표의 공개 범위에서
  const [choice, setChoice] = useState<ShareChoice>(() => defaultChoice(goal.share?.visibility ?? goal.visibility, minor));
  const [team, setTeam] = useState<string | null>(goal.share?.teamId ?? null);
  const teamId = pickTeam(choice, teams, team);
  const desc = describeGoal(goal.type, goal.details, t);
  const sec = goal.recordingSec;
  // 올릴 수 없는 목표면 이유를 먼저 보여 주고 [올리기]를 잠금
  const blocked: Msg | null = !dateOk ? msg('1년보다 오래된 목표는 올릴 수 없어요')
    : sec !== undefined && sec > MAX_DURATION_SEC ? msg('녹음이 너무 길어요 (15분까지). 조금 짧게 다시 녹음해 주세요')
      : null;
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
      {choice === '나만' && !blocked && <CText bold style={s.note}>{t('응원을 받으려면 들려줄 사람을 골라 주세요')}</CText>}
      <CText style={s.privacy}>🔒 {t('녹음과 제목에 이름·학교·연락처를 넣지 마세요.')}</CText>
      {!!goal.recordingSong && <CText style={s.privacy}>🎧 {t('이 녹음에는 노래({name})가 들어 있어요. 내가 만들었거나 써도 된다고 허락받은 노래일 때만 올려 주세요.', { name: goal.recordingSong })}</CText>}
      {!!blocked && <CText style={[s.warn, s.above]}>{t(blocked)}</CText>}
      {!!error && !busy && <CText style={[s.warn, s.above]}>{`${t('올리지 못했어요')}: ${t(error)}`}</CText>}
      {busy ? (
        <View style={s.busyRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={colors.ink} />
          <CText style={s.busyText}>{t('올리는 중… 앱을 켜 둔 채로 기다려 주세요')}</CText>
        </View>
      ) : (
        <CButton label={resume ? t('⚠️ 이어서 올리기') : t('📤 올리기')} color={colors.green}
          disabled={!goal.recordingUri || !!blocked || choice === '나만' || (choice === '우리팀만' && !teamId)}
          onPress={() => { if (choice !== '나만') onUpload(choice, teamId); }} />
      )}
    </View>
  );
}

/** 나눈 목표 관리 화면 */
function ManagePanel({ goal, stale, stats, busy, error, minor, canEdit, teams, onChange, onStop, replaceButton }: {
  goal: Goal; stale: boolean; stats: MyPostStat | null; busy: boolean; error: Msg | null; minor: boolean; canEdit: boolean; teams: Team[];
  onChange: (c: ShareVisibility, teamId: string | null) => void; onStop: () => void; replaceButton: ReactNode;
}) {
  const { t } = useI18n();
  const share = goal.share!;
  const [editing, setEditing] = useState(false);
  const [choice, setChoice] = useState<ShareChoice>(() => defaultChoice(share.visibility, minor));
  const [team, setTeam] = useState<string | null>(share.teamId);
  const teamId = pickTeam(choice, teams, team);
  const teamName = share.teamId ? teams.find((x) => x.id === share.teamId)?.name : undefined;
  return (
    <View>
      <CText bold style={s.title}>{goal.title}</CText>
      {stats && <CText bold style={s.h2}>📣 {t('올린 연습 관리 (좋아요 {n}개)', { n: stats.likeCount })}</CText>}
      {stats && <CText style={s.note}>{t('👍 {likes} · 👎 {dislikes} (👎는 나만 보여요)', { likes: stats.likeCount, dislikes: stats.dislikeCount })}</CText>}
      {stats?.hidden && <CText style={s.warn}>{t('🙈 이 글은 지금 다른 사람에게 숨겨져 있어요. 문의: {email}', { email: CONTACT_EMAIL })}</CText>}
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
          <CText style={[s.note, s.above]}>{t('좋아요·싫어요는 처음부터 다시 시작해요.')}</CText>
          {replaceButton}
        </View>
      )}
      {editing && canEdit ? (
        <View style={s.block}>
          <AudiencePicker choice={choice} onChoice={setChoice} team={team} onTeam={setTeam} minor={minor} teams={teams} />
          <View style={s.row}>
            <CButton small label={t('저장')} color={colors.green} disabled={busy || (choice === '우리팀만' && !teamId)}
              onPress={() => {
                // '나만' = 글을 내리는 것과 같음 (받은 좋아요도 지워지니 먼저 물어봄)
                if (choice === '나만') return onStop();
                onChange(choice, teamId);
                setEditing(false);
              }} />
            <CButton small label={t('취소')} color={colors.card} onPress={() => setEditing(false)} />
          </View>
        </View>
      ) : (
        <View style={s.row}>
          {canEdit && <CButton small label={`🌏 ${t('공개 범위 바꾸기')}`} color={colors.sky} disabled={busy} onPress={() => setEditing(true)} />}
          <CButton small label={`🗑 ${t('응원 그만받기')}`} color={colors.card} disabled={busy} onPress={onStop} />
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
  above: { marginBottom: 10 }, // 바로 아래에 버튼이 오는 글
  privacy: { fontSize: 16, marginTop: 12, marginBottom: 12 },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 10 },
  busyText: { fontSize: 16, flexShrink: 1 },
  block: { marginTop: 12 },
  row: { flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' },
});
