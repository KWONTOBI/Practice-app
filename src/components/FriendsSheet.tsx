// 👥 친구 창 (📣 응원 탭에서만 엶): 닉네임으로 친구 요청, 받은·보낸 요청, 내 친구, 차단한 사람
// - 확인 대화창은 이 창 안(overlay)에 띄움 (아이폰은 창 위에 창을 못 띄움. 휴대폰은 시스템 알림창)
// - 사람 줄마다 ⋯ → 🚩 이 사람 신고(이유를 그 자리에서 고름) / 차단. 팀 창(TeamsSheet)도 같은 줄을 씀
// 약속 문서: supabase/SHARING.md §C.5 친구·팀
import { ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { useAvatars } from '../avatar/AvatarProvider';
import { useDialog } from '../dialog';
import { useI18n } from '../i18n/I18nProvider';
import {
  blockUser, cancelFriendRequest, type Friend, listBlocked, listFriends, removeFriend, reportUser, respondFriendRequest,
  sendFriendRequest, unblockUser,
} from '../sharing/api';
import { friendResultMessage, personErrorMessage, serverErrorCode, sharingErrorMessage } from '../sharing/errors';
import { cleanNicknameQuery, type ReportReason } from '../sharing/rules';
import { useShare } from '../sharing/ShareProvider';
import { colors } from '../theme';
import { useAvatarReport, UserAvatar } from './Avatar';
import { CButton, CInput, CText, Label } from './crayon';
import { ReportReasons } from './FeedCard';
import { Sheet } from './Sheet';
import type { Notify } from './SharingGate';

/** 사람 신고·차단 (친구 창·팀 창이 같이 씀). 차단했거나 이미 없는 사람이면 reload 로 목록을 다시 불러옴 */
export function usePersonSafety(notify: Notify, reload: () => void) {
  const { t } = useI18n();
  const { refresh } = useShare();
  const reportAvatar = useAvatarReport(notify);
  const fail = (e: unknown) => {
    notify(t(personErrorMessage(e)));
    if (serverErrorCode(e) !== 'not_found') return;
    reload(); // 탈퇴 등으로 이제 없는 사람 → 목록에서 사라지게
    void refresh();
  };
  /** 신고. 성공하면 true (펼친 이유 칸을 닫음) */
  const report = async (userId: string, reason: ReportReason): Promise<boolean> => {
    try {
      await reportUser(userId, reason);
      notify(t('신고했어요. 운영자가 24시간 안에 확인할게요.'));
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  /** 차단 확인 → 차단 */
  const block = (userId: string, nickname: string) => {
    notify(t('{nickname}님을 차단할까요?', { nickname }),
      t('서로의 글이 안 보이고, 친구 관계가 끊기고, 친구 요청·좋아요·싫어요도 막혀요. 상대에게는 알리지 않아요.'), [
        { text: t('취소'), style: 'cancel' },
        {
          text: t('차단하기'), style: 'destructive', onPress: () => {
            void (async () => {
              try {
                await blockUser(userId);
                notify(t('차단했어요'));
                reload();
                void refresh(); // 친구 관계·받은 요청 수가 바뀜
              } catch (e) {
                fail(e);
              }
            })();
          },
        },
      ]);
  };
  return { report, reportAvatar, block };
}

/**
 * 사람 한 줄: 이름·설명, 버튼들(children), ⋯ 메뉴.
 * ⋯ 를 누르면 그 자리에서 [extra…] [🚩 이 사람 신고] [차단]이 펼쳐지고, 신고는 이유 칩까지 그 자리에서.
 * onReport·onBlock 이 없으면(나 자신) ⋯ 를 안 보여 줌.
 * avatarOf: 이름 앞에 이 사람의 이모지·사진 (차단한 사람은 안 보이므로 안 넣음)
 */
export function PersonRow({ name, sub, children, busy, extra, avatarOf, onReport, onReportAvatar, onBlock }: {
  name: string; avatarOf?: string; sub?: string; children?: ReactNode; busy: boolean;
  extra?: { label: string; onPress: () => void }[];
  onReport?: (r: ReportReason) => Promise<boolean>; onReportAvatar?: (r: ReportReason) => Promise<boolean>; onBlock?: () => void;
}) {
  const { t } = useI18n();
  const { shownFor } = useAvatars();
  const [panel, setPanel] = useState<'none' | 'menu' | 'report' | 'avatar'>('none');
  const send = panel === 'avatar' ? onReportAvatar : onReport; // 지금 펼친 신고
  const hasMenu = !!onReport || !!onBlock || (extra?.length ?? 0) > 0;
  const close = () => setPanel('none');
  return (
    <View style={s.person}>
      <View style={s.personHead}>
        {!!avatarOf && <UserAvatar userId={avatarOf} size={34} />}
        <View style={s.personText}>
          <CText bold style={s.name}>{name}</CText>
          {!!sub && <CText style={s.sub}>{sub}</CText>}
        </View>
        {children}
        {hasMenu && (
          <Pressable onPress={() => setPanel(panel === 'none' ? 'menu' : 'none')} accessibilityRole="button"
            accessibilityLabel={t('더 보기 (신고·차단)')} accessibilityState={{ expanded: panel !== 'none' }} hitSlop={4}
            style={({ pressed }) => [s.more, panel !== 'none' && s.moreOn, pressed && s.pressed]}>
            <CText bold style={s.moreText}>⋯</CText>
          </Pressable>
        )}
      </View>
      {panel === 'menu' && (
        <View style={s.row}>
          {extra?.map((x) => (
            <CButton key={x.label} small label={x.label} color={colors.card} disabled={busy} onPress={() => { close(); x.onPress(); }} />
          ))}
          {onReport && <CButton small label={t('🚩 이 사람 신고')} color={colors.yellow} disabled={busy} onPress={() => setPanel('report')} />}
          {onReportAvatar && avatarOf && shownFor(avatarOf) && (
            <CButton small label={t('🚩 이모지·사진 신고')} color={colors.card} disabled={busy} onPress={() => setPanel('avatar')} />
          )}
          {onBlock && <CButton small label={t('차단')} color={colors.card} disabled={busy} onPress={() => { close(); onBlock(); }} />}
        </View>
      )}
      {(panel === 'report' || panel === 'avatar') && send && (
        <ReportReasons busy={busy} onCancel={close} onSubmit={(r) => { void send(r).then((ok) => { if (ok) close(); }); }} />
      )}
    </View>
  );
}

type Blocked = { userId: string; nickname: string; blockedAt: string };
type Lists = { friends: Friend[]; blocked: Blocked[] };

export function FriendsSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const { t, tx } = useI18n();
  const { refresh } = useShare();
  const { showDialog, dialogView } = useDialog();
  const [lists, setLists] = useState<Lists | null>(null);
  const [error, setError] = useState(false);
  const [name, setName] = useState('');
  const [sending, setSending] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null); // 서버에 묻는 중인 사람
  const seq = useRef(0);

  /** 친구·요청·차단 목록 불러오기. 화면 상태는 답이 온 뒤(then 안)에서만 바꿈 → 창을 열 때 effect 에서 불러도 됨 */
  const load = useCallback((): Promise<void> => {
    const my = ++seq.current;
    return Promise.all([listFriends(), listBlocked()]).then(
      ([friends, blocked]) => {
        if (seq.current !== my) return;
        setLists({ friends, blocked });
        setError(false);
      },
      () => {
        if (seq.current === my) setError(true);
      },
    );
  }, []);

  // 창을 열 때마다 새로 불러옴
  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  const after = () => {
    void load();
    void refresh(); // 함께 탭 배지(받은 친구 요청 수)
  };
  const safety = usePersonSafety(showDialog, after);

  /** 사람 한 명에 대한 일 (버튼 잠금 + 오류 안내) */
  const run = async (id: string, work: () => Promise<void>) => {
    setBusyId(id);
    try {
      await work();
      after();
    } catch (e) {
      showDialog(t(personErrorMessage(e)));
      if (serverErrorCode(e) === 'not_found') after(); // 그사이 취소된 요청·탈퇴한 사람 → 목록에서 사라지게
    } finally {
      setBusyId(null);
    }
  };

  const query = cleanNicknameQuery(name);
  const send = async () => {
    if (!query || sending) return;
    setSending(true);
    try {
      const r = await sendFriendRequest(query);
      showDialog(t(friendResultMessage(r)));
      if (r === 'sent' || r === 'accepted') {
        setName('');
        after();
      }
    } catch (e) {
      showDialog(t(sharingErrorMessage(e)));
    } finally {
      setSending(false);
    }
  };

  const confirmUnfriend = (f: Friend) => {
    showDialog(t('{nickname}님과 친구를 끊을까요?', { nickname: f.nickname }), t('친구 글만 모아 볼 때 더 이상 안 보여요.'), [
      { text: t('취소'), style: 'cancel' },
      { text: t('친구 끊기'), style: 'destructive', onPress: () => void run(f.userId, () => removeFriend(f.userId)) },
    ]);
  };

  const incoming = lists?.friends.filter((f) => f.state === 'incoming') ?? [];
  const outgoing = lists?.friends.filter((f) => f.state === 'outgoing') ?? [];
  const friends = lists?.friends.filter((f) => f.state === 'friend') ?? [];
  const blocked = lists?.blocked ?? [];
  const person = (f: { userId: string; nickname: string }) => ({
    busy: busyId === f.userId,
    avatarOf: f.userId,
    onReport: (r: ReportReason) => safety.report(f.userId, r),
    onReportAvatar: (r: ReportReason) => safety.reportAvatar(f.userId, r),
    onBlock: () => safety.block(f.userId, f.nickname),
  });

  return (
    <Sheet visible={visible} onClose={onClose} title={t('👥 친구')} overlay={dialogView}>
      <Label>{t('닉네임으로 친구 요청')}</Label>
      <View style={s.inputRow}>
        <CInput style={s.input} value={name} onChangeText={setName} placeholder={t('친구 닉네임 (정확히)')} autoCapitalize="none"
          autoCorrect={false} maxLength={12} returnKeyType="send" onSubmitEditing={() => void send()} accessibilityLabel={t('친구 닉네임 (정확히)')} />
        <CButton label={t('요청 보내기')} color={colors.green} disabled={!query || sending} onPress={() => void send()} />
      </View>

      {error && (
        <View style={s.row}>
          <CText style={s.note}>{t('📡 인터넷 연결을 확인해 주세요')}</CText>
          <CButton small label={t('다시')} color={colors.sky} onPress={() => void load()} />
        </View>
      )}
      {!lists && !error && <ActivityIndicator color={colors.ink} style={s.spinner} />}

      {incoming.length > 0 && (
        <View style={s.section}>
          <CText bold style={s.h2} accessibilityRole="header">{t('받은 요청')}</CText>
          {incoming.map((f) => (
            <PersonRow key={f.userId} name={f.nickname} sub={f.instrument ? tx(f.instrument) : undefined} {...person(f)}>
              <CButton small label={t('수락')} color={colors.green} disabled={busyId === f.userId}
                onPress={() => void run(f.userId, () => respondFriendRequest(f.userId, true))} />
              <CButton small label={t('거절')} color={colors.card} disabled={busyId === f.userId}
                onPress={() => void run(f.userId, () => respondFriendRequest(f.userId, false))} />
            </PersonRow>
          ))}
        </View>
      )}

      {outgoing.length > 0 && (
        <View style={s.section}>
          <CText bold style={s.h2} accessibilityRole="header">{t('보낸 요청')}</CText>
          {outgoing.map((f) => (
            <PersonRow key={f.userId} name={f.nickname} avatarOf={f.userId} sub={f.instrument ? tx(f.instrument) : undefined} busy={busyId === f.userId}>
              <CButton small label={t('취소')} color={colors.card} disabled={busyId === f.userId}
                onPress={() => void run(f.userId, () => cancelFriendRequest(f.userId))} />
            </PersonRow>
          ))}
        </View>
      )}

      {lists && (
        <View style={s.section}>
          <CText bold style={s.h2} accessibilityRole="header">{t('내 친구 ({n})', { n: friends.length })}</CText>
          {friends.length === 0 && incoming.length === 0 && outgoing.length === 0 && (
            <CText style={s.note}>{t('아직 친구가 없어요. 친구의 닉네임을 정확히 적어 요청을 보내 봐요.')}</CText>
          )}
          {friends.map((f) => (
            <PersonRow key={f.userId} name={f.nickname} sub={f.instrument ? tx(f.instrument) : undefined} {...person(f)}
              extra={[{ label: t('친구 끊기'), onPress: () => confirmUnfriend(f) }]} />
          ))}
        </View>
      )}

      {blocked.length > 0 && (
        <View style={s.section}>
          <CText bold style={s.h2} accessibilityRole="header">{t('🚫 차단한 사람')}</CText>
          {blocked.map((b) => (
            <PersonRow key={b.userId} name={b.nickname} busy={busyId === b.userId}>
              <CButton small label={t('차단 풀기')} color={colors.card} disabled={busyId === b.userId}
                onPress={() => void run(b.userId, () => unblockUser(b.userId))} />
            </PersonRow>
          ))}
        </View>
      )}
    </Sheet>
  );
}

const s = StyleSheet.create({
  inputRow: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' },
  input: { flex: 1, minWidth: 160 },
  section: { marginTop: 18 },
  h2: { fontSize: 21, marginBottom: 6 },
  note: { fontSize: 16, color: colors.inkSoft },
  spinner: { marginTop: 16 },
  row: { flexDirection: 'row', gap: 8, marginTop: 8, flexWrap: 'wrap', alignItems: 'center' },
  person: { paddingVertical: 8, borderBottomWidth: 1.5, borderColor: colors.hint, borderStyle: 'dashed' },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  personText: { flex: 1, minWidth: 120 },
  name: { fontSize: 19 },
  sub: { fontSize: 15, color: colors.inkSoft },
  more: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: 'transparent', borderRadius: 12 },
  moreOn: { borderColor: colors.ink },
  moreText: { fontSize: 24, lineHeight: 28 },
  pressed: { transform: [{ scale: 0.95 }] },
});
