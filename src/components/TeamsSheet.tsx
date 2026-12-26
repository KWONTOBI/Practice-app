// 🎺 팀 창 (📣 응원 탭에서만 엶): 팀 만들기, 초대 코드로 들어가기, 내 팀 목록
// - 팀을 누르면 같은 창 안에서 펼침: 초대 코드(팀장만), 팀원, 팀 나가기·지우기
// - 확인 대화창은 이 창 안(overlay)에 띄움 (아이폰은 창 위에 창을 못 띄움)
// 약속 문서: supabase/SHARING.md §C.5 친구·팀
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Share, StyleSheet, Text, View } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { useAvatars } from '../avatar/AvatarProvider';
import { useDialog } from '../dialog';
import { useI18n } from '../i18n/I18nProvider';
import {
  createTeam, deleteTeam, joinTeam, leaveTeam, listMyTeams, listTeamMembers, removeTeamMember, rotateTeamCode, type Team, type TeamMember,
} from '../sharing/api';
import { joinResultMessage, serverErrorCode, sharingErrorMessage } from '../sharing/errors';
import { cleanInviteCode, cleanTeamName, formatInviteCode } from '../sharing/rules';
import { useShare } from '../sharing/ShareProvider';
import { colors, fonts } from '../theme';
import { CButton, CInput, CText, Label } from './crayon';
import { PersonRow, usePersonSafety } from './FriendsSheet';
import { Sheet } from './Sheet';
import type { Notify } from './SharingGate';

/** 펼친 팀 하나: 초대 코드, 팀원, 나가기·지우기 */
function TeamDetail({ team, notify, onChanged, onGone }: {
  team: Team; notify: Notify;
  onChanged: () => void; // 팀 정보(인원·코드)가 바뀜 → 내 팀 목록 새로고침
  onGone: () => void; // 팀에서 나갔거나 팀을 지움 → 접기
}) {
  const { t, tx } = useI18n();
  const auth = useAuth();
  const [members, setMembers] = useState<TeamMember[] | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // 서버에 묻는 중인 일 (사람 id 또는 'team')
  const seq = useRef(0);
  const owner = team.role === 'owner';

  /** 팀원 불러오기. 화면 상태는 답이 온 뒤(then 안)에서만 바꿈 → 펼칠 때 effect 에서 불러도 됨 */
  const load = useCallback((): Promise<void> => {
    const my = ++seq.current;
    return listTeamMembers(team.id).then(
      (list) => {
        if (seq.current !== my) return;
        setMembers(list);
        setError(false);
      },
      () => {
        if (seq.current === my) setError(true);
      },
    );
  }, [team.id]);

  // 펼칠 때 팀원 불러오기
  useEffect(() => {
    void load();
  }, [load]);

  const safety = usePersonSafety(notify, () => void load());

  /** 서버 일 하나 (버튼 잠금 + 오류 안내). 성공하면 true */
  const run = async (id: string, work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(id);
    try {
      await work();
      return true;
    } catch (e) {
      notify(t(sharingErrorMessage(e)));
      // 그사이 팀장이 바뀌었거나 팀에서 빠졌거나 팀이 지워짐 → 지금 팀 목록을 다시 받음
      const code = serverErrorCode(e);
      if (code === 'not_team_owner' || code === 'not_team_member' || code === 'not_found') onChanged();
      return false;
    } finally {
      setBusy(null);
    }
  };

  // 초대 코드 보내기: 휴대폰은 공유 창, 웹은 공유 기능이 없으면 복사
  const sendCode = async (code: string) => {
    const message = t('Practice and peace에서 우리 팀에 들어와요! 초대 코드: {code}', { code: formatInviteCode(code) });
    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.share) {
      try {
        await navigator.clipboard.writeText(message);
        notify(t('코드를 복사했어요'));
      } catch {
        // 복사도 안 되면: 화면의 코드를 길게 눌러 직접 복사 (글자 선택 가능)
      }
      return;
    }
    try {
      await Share.share({ message });
    } catch {
      // 공유 창을 닫은 것 등: 할 일 없음
    }
  };

  const confirmRotate = () => {
    notify(t('코드를 새로 만들까요?'), t('예전 코드로는 더 이상 들어올 수 없어요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('코드 새로 만들기'), style: 'destructive', onPress: () => {
        void run('team', () => rotateTeamCode(team.id)).then((ok) => { if (ok) onChanged(); });
      } },
    ]);
  };
  const confirmKick = (m: TeamMember) => {
    // 서버가 내보낼 때 초대 코드를 바꿈 (SR-08) → 미리 알려 주고, 끝나면 onChanged 로 새 코드를 다시 받음
    notify(t('{nickname}님을 팀에서 내보낼까요?', { nickname: m.nickname }), t('초대 코드도 새로 바뀌어요. 예전 코드로는 더 이상 들어올 수 없어요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('내보내기'), style: 'destructive', onPress: () => {
        void run(m.userId, () => removeTeamMember(team.id, m.userId)).then((ok) => {
          if (!ok) return;
          void load();
          onChanged();
        });
      } },
    ]);
  };
  const confirmLeave = () => {
    notify(t('팀을 나갈까요?'), t('팀장이 나가면 가장 먼저 들어온 팀원이 팀장이 돼요. 혼자면 팀이 지워져요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('팀 나가기'), style: 'destructive', onPress: () => {
        void run('team', () => leaveTeam(team.id)).then((ok) => { if (ok) onGone(); });
      } },
    ]);
  };
  const confirmDelete = () => {
    notify(t('팀을 지울까요?'), t('이 팀에 올린 글은 쓴 사람만 볼 수 있게 바뀌어요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('팀 지우기'), style: 'destructive', onPress: () => {
        void run('team', () => deleteTeam(team.id)).then((ok) => { if (ok) onGone(); });
      } },
    ]);
  };

  return (
    <View style={s.detail}>
      <Label>{t('초대 코드')}</Label>
      {owner && team.inviteCode ? (
        <>
          <Text selectable style={s.code} accessibilityLabel={`${t('초대 코드')} ${[...team.inviteCode].join(' ')}`}>
            {formatInviteCode(team.inviteCode)}
          </Text>
          <View style={s.row}>
            <CButton small label={t('📨 코드 보내기')} color={colors.sky} onPress={() => void sendCode(team.inviteCode ?? '')} />
            <CButton small label={t('코드 새로 만들기')} color={colors.card} disabled={busy === 'team'} onPress={confirmRotate} />
          </View>
        </>
      ) : (
        <CText style={s.note}>{t('초대 코드는 팀장에게 물어보세요.')}</CText>
      )}

      <CText bold style={s.h3} accessibilityRole="header">{t('팀원')}</CText>
      {error && (
        <View style={s.row}>
          <CText style={s.note}>{t('📡 인터넷 연결을 확인해 주세요')}</CText>
          <CButton small label={t('다시')} color={colors.sky} onPress={() => void load()} />
        </View>
      )}
      {!members && !error && <ActivityIndicator color={colors.ink} style={s.spinner} />}
      {members?.map((m) => {
        const me = m.userId === auth.userId;
        const name = m.role === 'owner' ? `${m.nickname} · ${t('👑 팀장')}` : m.nickname;
        return (
          <PersonRow key={m.userId} avatarOf={m.userId} name={me ? `⭐ ${name}` : name} sub={m.instrument ? tx(m.instrument) : undefined} busy={busy === m.userId}
            onReport={me ? undefined : (r) => safety.report(m.userId, r)}
            onReportAvatar={me ? undefined : (r) => safety.reportAvatar(m.userId, r)}
            onBlock={me ? undefined : () => safety.block(m.userId, m.nickname)}>
            {owner && !me && (
              <CButton small label={t('내보내기')} color={colors.card} disabled={busy === m.userId} onPress={() => confirmKick(m)} />
            )}
          </PersonRow>
        );
      })}

      <View style={[s.row, s.gap]}>
        <CButton small label={t('팀 나가기')} color={colors.card} disabled={busy === 'team'} onPress={confirmLeave} />
        {owner && <CButton small label={t('팀 지우기')} color={colors.red} textColor="#fff" disabled={busy === 'team'} onPress={confirmDelete} />}
      </View>
    </View>
  );
}

export function TeamsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const share = useShare();
  const { refresh } = share;
  const { recheck } = useAvatars();
  const { showDialog, dialogView } = useDialog();
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'create' | 'join' | null>(null);
  const [openId, setOpenId] = useState<string | null>(null); // 펼친 팀
  const teams = share.teams;

  // 창을 열 때마다 내 팀 새로고침
  useEffect(() => {
    if (visible) void refresh();
  }, [visible, refresh]);

  const teamName = cleanTeamName(name);
  const inviteCode = cleanInviteCode(code);

  const create = async () => {
    if (!teamName || busy) return;
    setBusy('create');
    // 만들기 전의 내 팀: 시간이 지나 답을 못 받았을 때 새로 생긴 팀을 찾으려고
    const before = new Set(teams.map((x) => x.id));
    try {
      const r = await createTeam(teamName);
      setName('');
      await refresh();
      setOpenId(r.teamId); // 새 팀을 펼쳐서 초대 코드를 바로 보여 줌
    } catch (e) {
      // 답만 늦었고 서버에는 팀이 생겼을 수 있음 → 같은 이름의 내가 팀장인 새 팀이 있으면 만든 것으로 봄
      if (e instanceof Error && e.message === 'timeout') {
        const made = (await listMyTeams().catch(() => [] as Team[]))
          .find((x) => x.role === 'owner' && x.name === teamName && !before.has(x.id));
        if (made) {
          setName('');
          await refresh();
          setOpenId(made.id);
          return;
        }
      }
      showDialog(t(sharingErrorMessage(e)));
      void refresh(); // 실패해도 서버의 지금 팀 목록을 다시 받음
    } finally {
      setBusy(null);
    }
  };

  const join = async () => {
    if (!inviteCode || busy) return;
    setBusy('join');
    try {
      const r = await joinTeam(inviteCode);
      const m = joinResultMessage(r.status, r.teamName);
      showDialog(t(m.msg, m.params));
      if (r.status === 'joined' || r.status === 'already') {
        setCode('');
        recheck(true); // 이제 같은 팀 → '우리팀만'으로 해 둔 이모지·사진이 보이게 다시 물어봄
        await refresh();
        if (r.teamId) setOpenId(r.teamId);
      }
    } catch (e) {
      showDialog(t(sharingErrorMessage(e)));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title={t('🎺 팀')} overlay={dialogView}>
      <Label>{t('팀 만들기')}</Label>
      <View style={s.inputRow}>
        <CInput style={s.input} value={name} onChangeText={setName} placeholder={t('팀 이름 (2~20자)')} maxLength={40}
          returnKeyType="done" onSubmitEditing={() => void create()} accessibilityLabel={t('팀 이름 (2~20자)')} />
        <CButton label={t('만들기')} color={colors.green} disabled={!teamName || busy !== null} onPress={() => void create()} />
      </View>

      <Label>{t('초대 코드로 들어가기')}</Label>
      <View style={s.inputRow}>
        <CInput style={s.input} value={code} onChangeText={setCode} placeholder={t('초대 코드 8글자')} autoCapitalize="characters"
          autoCorrect={false} maxLength={12} returnKeyType="go" onSubmitEditing={() => void join()} accessibilityLabel={t('초대 코드 8글자')} />
        <CButton label={t('들어가기')} color={colors.sky} disabled={!inviteCode || busy !== null} onPress={() => void join()} />
      </View>

      <View style={s.section}>
        {teams.length === 0 && <CText style={s.note}>{t('아직 팀이 없어요. 팀을 만들거나 초대 코드로 들어가 봐요.')}</CText>}
        {teams.map((tm) => {
          const open = openId === tm.id;
          return (
            <View key={tm.id} style={[s.team, open && s.teamOpen]}>
              <Pressable onPress={() => setOpenId(open ? null : tm.id)} accessibilityRole="button" accessibilityState={{ expanded: open }}
                style={({ pressed }) => [s.teamHead, pressed && s.pressed]}>
                <CText bold={open} style={s.teamName}>
                  {open ? '▾ ' : '▸ '}{t('{name} · {n}명', { name: tm.name, n: tm.memberCount })}
                </CText>
                {tm.role === 'owner' && <CText style={s.note}>{t('👑 팀장')}</CText>}
              </Pressable>
              {open && (
                <TeamDetail key={tm.id} team={tm} notify={showDialog}
                  onChanged={() => void refresh()}
                  onGone={() => { setOpenId(null); void refresh(); }} />
              )}
            </View>
          );
        })}
      </View>
    </Sheet>
  );
}

const s = StyleSheet.create({
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap', marginBottom: 8 },
  input: { flex: 1, minWidth: 160 },
  section: { marginTop: 12 },
  note: { fontSize: 16, color: colors.inkSoft },
  spinner: { marginTop: 10 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' },
  gap: { marginTop: 16 },
  team: { borderWidth: 2, borderColor: colors.hint, borderRadius: 14, marginBottom: 10, backgroundColor: colors.card },
  teamOpen: { borderWidth: 3, borderColor: colors.ink },
  teamHead: { minHeight: 48, paddingHorizontal: 12, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  teamName: { fontSize: 19, flexShrink: 1 },
  detail: { paddingHorizontal: 12, paddingBottom: 12 },
  code: { fontFamily: fonts.bold, fontSize: 28, letterSpacing: 2, color: colors.ink, marginVertical: 4 },
  h3: { fontSize: 19, marginTop: 14, marginBottom: 2 },
  pressed: { opacity: 0.7 },
});
