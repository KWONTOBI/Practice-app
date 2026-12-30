// 📣 응원 탭: 친구·팀·모두가 올린 연습을 듣고 좋아요·싫어요.
// - 나눔 준비가 안 끝났으면 그 자리에 준비 단계(SharingGate)를 보여 줌
// - 글은 메모리에만 (폰에 저장 안 함). 탭을 열 때마다 새로 불러오고, 내 빈 녹음 파일 정리(cleanupMyFiles)도 조용히 한 번
// - 재생기는 하나만: ▶️ → 임시 재생 주소 → 재생. 오류면 새 주소로 한 번만 다시 (듣던 자리에서 이어서)
//   멈췄다 다시 들을 때 주소가 남은 시간보다 먼저 끝나면 새 주소로 바꿔 같은 자리에서 이어서
// 약속 문서: supabase/SHARING.md §C.5 피드
import { useAudioPlayerStatus } from 'expo-audio';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { applyListenVolume, useListenGain } from '../audio/listenVolume';
import { useKeepRate } from '../player/useKeepRate';
import { useAuth } from '../auth/AuthProvider';
import { useAvatars } from '../avatar/AvatarProvider';
import { CButton, CText, OptionChips } from '../components/crayon';
import { renderLockScroll } from '../components/ScrollLock';
import { useAvatarReport } from '../components/Avatar';
import { FeedCard } from '../components/FeedCard';
import { FriendsSheet } from '../components/FriendsSheet';
import { SharingGate } from '../components/SharingGate';
import { TeamsSheet } from '../components/TeamsSheet';
import { useDialog } from '../dialog';
import { availableDislikes, likesNeededForNextDislike, type Reaction, type ReactionStats } from '../feedbackRule';
import { msg } from '../i18n/fill';
import { useI18n } from '../i18n/I18nProvider';
import type { Msg } from '../i18n/messages';
import {
  blockUser, changeAudience, cleanupMyFiles, deletePost, getAudioUrl, getFeed, getReactionStats, reportPost, setReaction,
} from '../sharing/api';
import { personErrorMessage, serverErrorCode, sharingErrorMessage } from '../sharing/errors';
import {
  CONTACT_EMAIL, MAX_DURATION_SEC, mergePosts, optimistic, reactionPlan, statsWithChanges, toServerVisibility,
  type FeedCursor, type FeedPost, type FeedScope, type ReactionChange, type ReportReason, type ShareVisibility,
} from '../sharing/rules';
import { useShare } from '../sharing/ShareProvider';
import { colors, MAX_CONTENT_WIDTH } from '../theme';
import { useAudioPlayer } from '../audio/player';
import { KEEP_ALIVE, setMode, SOUND_MODE } from '../audio/session';

const WEB = Platform.OS === 'web';

const SCOPES: { id: FeedScope; label: Msg }[] = [
  { id: 'all', label: msg('전체') },
  { id: 'friends', label: msg('친구') },
  { id: 'team', label: msg('팀') },
  { id: 'mine', label: msg('내 글') },
];
const EMPTY: Record<FeedScope, Msg> = {
  all: msg('아직 올라온 연습이 없어요. 📒 목표에서 녹음하고 📣 응원받기로 첫 연습을 올려 봐요! 🐣'),
  friends: msg('친구를 추가하면 친구의 연습이 여기 보여요.'),
  team: msg('팀에 들어가면 팀 연습이 여기 보여요.'),
  mine: msg('아직 올린 연습이 없어요.'),
};
const ALL_TEAMS = ''; // 팀 칩의 '전체' (내 팀 전부)
// 글 하나만 다시 받을 때 쓰는 가장 큰 id: 목록 위치 (그 글의 시각, 이 id) 바로 앞 = 그 글부터
const MAX_UUID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
const LOAD_WAIT_MS = 8000; // 새 주소를 넣고 "다 불러옴"을 기다리는 최대 시간

/**
 * 불러온 목록. key(누구·어느 범위)가 지금과 다르면 화면에 안 씀 → 범위를 바꾸면 바로 예전 글이 사라짐
 * error: 'first' 첫 쪽을 못 받음 / 'more' 다음 쪽을 못 받음 / null 괜찮음
 */
type Feed = { key: string; posts: FeedPost[]; next: FeedCursor | null; error: 'first' | 'more' | null };
/** 고른(재생 중인) 글과 그 녹음 경로 */
type Playing = { id: string; path: string };

export function FeedScreen({ active }: { active: boolean }) {
  const { t } = useI18n();
  const share = useShare();
  const auth = useAuth();
  const { showDialog, dialogView } = useDialog();
  const { refresh, setStats } = share;
  const { recheck } = useAvatars();
  const reportAvatar = useAvatarReport(showDialog);
  const ready = share.gate === 'ready';
  const userId = auth.userId;

  // ── 범위 ──
  const [scope, setScope] = useState<FeedScope>('all');
  const [teamPick, setTeamPick] = useState(ALL_TEAMS);
  const teams = share.teams;
  // 팀이 2개 이상일 때만 팀을 골라 볼 수 있음 (고른 팀에서 나갔으면 전체로)
  const teamId = scope === 'team' && teams.length >= 2 && teams.some((tm) => tm.id === teamPick) ? teamPick : null;
  const key = `${userId ?? ''}|${scope}|${teamId ?? ''}`;

  // ── 목록 ──
  const [feed, setFeed] = useState<Feed | null>(null);
  const [refreshing, setRefreshing] = useState(false); // 당겨서 새로고침·🔄
  const [moreLoading, setMoreLoading] = useState(false); // 다음 20개
  const [busy, setBusy] = useState<Record<string, true>>({}); // 서버에 묻는 중인 글 (버튼 잠금)
  const seq = useRef(0); // 마지막으로 부탁한 첫 쪽 번호 → 늦게 온 예전 답은 버림
  const view = feed && feed.key === key ? feed : null;
  const posts = view?.posts ?? [];

  /** 첫 쪽 불러오기. 화면 상태는 답이 온 뒤(then 안)에서만 바꿈 → 탭을 열 때 effect 에서 불러도 됨 */
  const loadFirst = useCallback((k: string, sc: FeedScope, team: string | null): Promise<void> => {
    const my = ++seq.current;
    return getFeed(sc, { teamId: team }).then(
      (res) => {
        if (seq.current === my) setFeed({ key: k, posts: res.posts, next: res.next, error: null });
      },
      () => {
        if (seq.current !== my) return;
        // 예전에 받은 글은 그대로 두고 오류 줄만 보여 줌
        setFeed((f) => (f && f.key === k ? { ...f, error: 'first' } : { key: k, posts: [], next: null, error: 'first' }));
      },
    );
  }, []);

  // 탭을 열 때마다: 나눔 상태(통계·팀·받은 친구 요청 수) 새로고침
  useEffect(() => {
    if (!active) return;
    void refresh();
    recheck(); // 글쓴이들의 이모지·사진 (5분 안에 물어본 사람은 건너뜀)
  }, [active, refresh, recheck]);

  // 탭을 열 때마다(준비가 끝났으면): 올리다 만 내 녹음 파일 정리 (조용히, 실패해도 괜찮음)
  useEffect(() => {
    if (active && ready && userId) cleanupMyFiles().catch(() => {});
  }, [active, ready, userId]);

  // 탭을 열 때·범위를 바꿀 때: 첫 쪽 불러오기
  useEffect(() => {
    if (active && ready && userId) void loadFirst(key, scope, teamId);
  }, [active, ready, userId, key, scope, teamId, loadFirst]);

  const reload = async () => {
    if (!ready || !userId) return;
    setRefreshing(true);
    recheck(true);
    try {
      await Promise.all([loadFirst(key, scope, teamId), refresh()]);
    } finally {
      setRefreshing(false);
    }
  };

  /** 다음 20개. again: 다음 쪽에서 실패한 뒤 [다시]를 눌렀을 때 */
  const loadMore = async (again = false) => {
    if (!view?.next || moreLoading || (view.error && !(again && view.error === 'more'))) return;
    const my = seq.current;
    const k = view.key;
    setMoreLoading(true);
    try {
      const res = await getFeed(scope, { teamId, before: view.next });
      if (seq.current !== my) return; // 그 사이 첫 쪽을 새로 불렀으면 버림
      setFeed((f) => (f && f.key === k ? { ...f, posts: mergePosts(f.posts, res.posts), next: res.next, error: null } : f));
    } catch {
      if (seq.current !== my) return;
      setFeed((f) => (f && f.key === k ? { ...f, error: 'more' } : f));
    } finally {
      setMoreLoading(false);
    }
  };

  // [다시]: 첫 쪽부터 못 받았으면 처음부터, 다음 쪽에서 실패했으면 이어서
  const retry = () => void (view?.error === 'more' ? loadMore(true) : reload());

  const updatePost = (id: string, fn: (p: FeedPost) => FeedPost) =>
    setFeed((f) => (f ? { ...f, posts: f.posts.map((p) => (p.id === id ? fn(p) : p)) } : f));
  const setPostBusy = (id: string, on: boolean) =>
    setBusy((b) => {
      if (on) return { ...b, [id]: true };
      const rest = { ...b };
      delete rest[id];
      return rest;
    });

  // ── 재생 (재생기 하나) ──
  const player = useAudioPlayer(null, { updateInterval: 250, ...KEEP_ALIVE });
  const status = useAudioPlayerStatus(player);
  useListenGain(player);
  const [playing, setPlaying] = useState<Playing | null>(null);
  const [rate, setRate] = useState(1);
  const rateRef = useRef(1); // 늦게 끝나는 일(주소 받기)에서도 지금 속도를 쓰려고
  const playSeq = useRef(0); // 재생 시도 번호 (다른 글을 누르면 예전 시도의 늦은 답은 버림)
  const retried = useRef(false); // 이번 시도에서 새 주소로 다시 해 봤나
  // 이 번호의 시도에서 오는 재생 오류는 무시: 새 주소를 받는 중이거나 이미 멈춤 (웹은 실패 하나를 두 번 알려 줌)
  const quietSeq = useRef(-1);
  const srcUrl = useRef<string | null>(null); // 지금 재생기에 넣은 주소

  const stopPlaying = () => {
    quietSeq.current = ++playSeq.current;
    player.pause();
    setPlaying(null);
  };

  /** 목록에서 글 빼기 (신고·차단·나눔 그만하기). 재생 중인 글이면 멈춤 */
  const removePosts = (drop: (p: FeedPost) => boolean) => {
    const gone = posts.filter(drop).map((p) => p.id);
    if (playing && gone.includes(playing.id)) stopPlaying();
    setFeed((f) => (f ? { ...f, posts: f.posts.filter((p) => !drop(p)) } : f));
  };

  /** 그 사이 지워졌거나 이제 볼 수 없는 글(not_found)이면 목록에서 뺌. 뺐으면 true */
  const dropIfGone = (e: unknown, postId: string): boolean => {
    if (serverErrorCode(e) !== 'not_found') return false;
    removePosts((p) => p.id === postId);
    return true;
  };

  /** 앞으로 들을 실제 시간(초) = 남은 길이 ÷ 속도. 길이를 모르면 가장 긴 녹음(15분)으로 봄 */
  const needSecFrom = (pos: number, duration: number | null) =>
    Math.max(0, (duration && duration > 0 ? duration : MAX_DURATION_SEC) - pos) / rateRef.current;

  /**
   * 재생기에 주소를 넣고 pos 초부터 재생. pos 가 0보다 크면 다 불러온 뒤에 옮김 (불러오기 전에 옮기면 무시될 수 있음).
   * 그 사이 다른 시도가 시작되면(번호가 바뀜) 재생하지 않음
   */
  const loadAt = (url: string, pos: number, my: number) => new Promise<void>((resolve) => {
    srcUrl.current = url;
    player.replace({ uri: url });
    applyListenVolume(player);
    const start = () => {
      if (playSeq.current !== my) return resolve();
      const seek = pos > 0 ? player.seekTo(pos).catch(() => {}) : Promise.resolve();
      void seek.then(() => {
        if (playSeq.current !== my) return;
        player.setPlaybackRate(rateRef.current, 'high'); // 'high': 속도를 바꿔도 음 높이는 그대로
        player.play();
      }).finally(resolve);
    };
    if (pos <= 0) return start();
    let done = false;
    const once = () => {
      if (done) return;
      done = true;
      sub.remove();
      clearTimeout(timer);
      start();
    };
    const sub = player.addListener('playbackStatusUpdate', (st) => { if (st.isLoaded) once(); });
    const timer = setTimeout(once, LOAD_WAIT_MS); // "다 불러옴"이 안 와도 기다리다 한 번 시도
  });

  const startPlaying = async (post: FeedPost) => {
    const my = ++playSeq.current;
    retried.current = false;
    player.pause();
    setPlaying({ id: post.id, path: post.audioPath });
    try {
      const url = await getAudioUrl(post.audioPath, { needSec: needSecFrom(0, post.durationSec) });
      if (playSeq.current !== my) return;
      await setMode(SOUND_MODE).catch(() => {});
      if (playSeq.current !== my) return;
      await loadAt(url, 0, my);
    } catch (e) {
      if (playSeq.current !== my) return;
      setPlaying(null);
      showDialog(t(sharingErrorMessage(e)));
      dropIfGone(e, post.id);
    }
  };

  // 재생 오류: 주소가 만료됐을 수 있으니 새 주소로 한 번만 다시 (듣던 자리에서). 또 실패하면 안내
  const onPlayError = useEffectEvent(() => {
    const my = playSeq.current;
    if (!playing || quietSeq.current === my) return;
    if (retried.current) {
      stopPlaying();
      showDialog(t('이 녹음을 재생하지 못했어요'));
      return;
    }
    retried.current = true;
    quietSeq.current = my; // 새 주소를 넣을 때까지, 같은 실패를 또 알려 줘도 무시
    // 새 주소로 바꾸기 전에 듣던 자리를 기억
    const pos = player.currentTime > 0 ? player.currentTime : status.currentTime;
    getAudioUrl(playing.path, { fresh: true, needSec: needSecFrom(pos, status.duration) }).then((url) => {
      if (playSeq.current !== my) return;
      quietSeq.current = -1; // 이제부터 나는 오류는 새 주소의 오류
      return loadAt(url, pos, my);
    }).catch((e: unknown) => {
      if (playSeq.current !== my) return;
      stopPlaying();
      // 그사이 지워졌거나 볼 수 없게 된 글이면 그렇게 알려 주고 목록에서 뺌
      showDialog(t(serverErrorCode(e) === 'not_found' ? sharingErrorMessage(e) : msg('이 녹음을 재생하지 못했어요')));
      dropIfGone(e, playing.id);
    });
  });
  useEffect(() => {
    const sub = player.addListener('playbackStatusUpdate', (st) => {
      if (st.error) onPlayError();
    });
    return () => sub.remove();
  }, [player]);

  // 탭을 떠나거나 나눔 준비가 풀리면(로그아웃 등) 멈춤
  useEffect(() => {
    if (!active || !ready) player.pause();
  }, [active, ready, player]);

  /** 멈췄다 다시 재생: 받아 둔 주소가 남은 시간 안에 끝나면 새 주소로 바꿔 같은 자리에서 이어서 */
  const resume = async (pl: Playing, post: FeedPost) => {
    const my = ++playSeq.current;
    const finished = status.didJustFinish || (status.duration > 0 && status.currentTime >= status.duration - 0.05);
    const pos = finished ? 0 : player.currentTime;
    try {
      const url = await getAudioUrl(pl.path, { needSec: needSecFrom(pos, status.duration > 0 ? status.duration : post.durationSec) });
      if (playSeq.current !== my) return;
      if (url === srcUrl.current) {
        if (finished) await player.seekTo(0).catch(() => {});
        if (playSeq.current === my) player.play();
        return;
      }
      retried.current = false; // 새 주소로 바꿨으니 오류가 나면 다시 한 번 해 봄
      await loadAt(url, pos, my);
    } catch (e) {
      if (playSeq.current !== my) return;
      showDialog(t(sharingErrorMessage(e)));
      dropIfGone(e, post.id);
    }
  };

  const playToggle = (post: FeedPost) => {
    if (playing?.id !== post.id) return void startPlaying(post);
    if (status.playing) {
      playSeq.current++; // 다시 재생 준비 중이던 일이 있으면 취소
      return player.pause();
    }
    void resume(playing, post);
  };
  const skip = (sec: number) => {
    const max = status.duration > 0 ? status.duration : status.currentTime + sec;
    void player.seekTo(Math.max(0, Math.min(max, status.currentTime + sec)));
  };
  const changeRate = (r: number) => {
    setRate(r);
    rateRef.current = r;
    player.setPlaybackRate(r, 'high');
  };
  useKeepRate(player, status, rate);

  // ── 좋아요·싫어요 ──
  // 내 통계(누른 좋아요 수·쓸 수 있는 싫어요)는 먼저 화면에 반영하고, 겹쳐 보낸 요청이 다 끝난 뒤 한 번만 서버 값으로 맞춤
  // → 늦게 온 예전 답이나 실패한 요청이 다른 요청의 결과를 덮지 않음
  // 실패한 요청은 그 자리에서 통계에서도 뺌 → 인터넷이 끊겨 서버 값을 못 받아도 안 된 좋아요가 남지 않음
  const reactSeq = useRef(0); // 마지막으로 보낸 요청 번호
  const reactPending = useRef(0); // 아직 답이 안 온 요청 수
  const reactOverlap = useRef(false); // 요청이 겹쳤나 (겹쳤으면 마지막에 서버에서 다시 받음)
  // 지금 겹쳐 있는 요청들: 첫 요청 전의 통계(base)와 그 뒤에 바뀐 것들
  const reactBatch = useRef<{ base: ReactionStats | null; changes: ReactionChange[] }>({ base: null, changes: [] });

  /** 서버에서 내 통계를 다시 받음. 그 사이 새 요청을 보냈으면 버림 (그 요청이 끝날 때 다시 맞춤) */
  const resyncStats = () => {
    const my = reactSeq.current;
    getReactionStats().then((st) => {
      if (reactSeq.current === my && reactPending.current === 0) setStats(st);
    }).catch(() => {}); // 못 받으면 지금 값 그대로 (다음 새로고침 때 맞춰짐)
  };

  /** 답이 늦어 못 받음: 서버에는 반영됐을 수 있으니 그 글의 지금 상태를 다시 받아 돌려줌. 못 받으면 null */
  const refetchPost = async (post: FeedPost, sc: FeedScope, team: string | null): Promise<FeedPost | null> => {
    try {
      const res = await getFeed(sc, { teamId: team, before: { publishedAt: post.publishedAt, id: MAX_UUID }, limit: 5 });
      return res.posts.find((p) => p.id === post.id) ?? null;
    } catch {
      return null;
    }
  };

  const react = async (post: FeedPost, next: Reaction | null) => {
    if (busy[post.id] || post.isMine) return;
    const before = share.stats;
    if (before) {
      const plan = reactionPlan(before, post.myReaction, next, post.isMine);
      if (!plan.ok) {
        if (plan.reason === 'dislike_not_allowed') {
          showDialog(t('싫어요를 지금은 쓸 수 없어요'),
            t('싫어요는 다른 사람 연습에 좋아요를 10번 누를 때마다 1번 쓸 수 있어요. 앞으로 좋아요 {n}번 더!', { n: plan.needLikes }));
        }
        return;
      }
    }
    // 서버 답을 기다리지 않고 먼저 화면에 → 서버 값으로 바꿈 → 실패하면 글과 통계를 되돌리고 통계는 서버에서 다시 받아 봄
    const sc = scope;
    const team = teamId;
    updatePost(post.id, (p) => optimistic(p, next));
    if (reactPending.current === 0) reactBatch.current = { base: before, changes: [] };
    const batch = reactBatch.current;
    const change: ReactionChange = { from: post.myReaction, to: next };
    batch.changes.push(change);
    const showStats = () => { if (batch.base) setStats(statsWithChanges(batch.base, batch.changes)); };
    showStats();
    setPostBusy(post.id, true);
    reactSeq.current++;
    if (reactPending.current > 0) reactOverlap.current = true;
    reactPending.current++;
    let fresh: ReactionStats | null = null;
    try {
      const r = await setReaction(post.id, next);
      updatePost(post.id, (p) => ({ ...p, likeCount: r.likeCount, myReaction: r.myReaction }));
      fresh = r.stats;
    } catch (e) {
      showDialog(t(sharingErrorMessage(e)));
      dropIfGone(e, post.id);
      // 시간 초과면 서버에 반영됐을 수 있음 → 그 글을 다시 받아 봄. 아니면(또는 못 받으면) 예전 값으로
      const timeout = e instanceof Error && e.message === 'timeout';
      const real = (timeout ? await refetchPost(post, sc, team) : null) ?? post;
      updatePost(post.id, (p) => ({ ...p, likeCount: real.likeCount, myReaction: real.myReaction }));
      change.to = real.myReaction;
      showStats();
    } finally {
      reactPending.current--;
      if (reactPending.current === 0) {
        const overlapped = reactOverlap.current;
        reactOverlap.current = false;
        // 혼자 끝난 요청이면 그 답을 그대로, 겹쳤거나 실패했으면 서버에서 다시 받음
        if (fresh && !overlapped) setStats(fresh);
        else resyncStats();
      }
      setPostBusy(post.id, false);
    }
  };

  // ── 차단 ──
  const block = async (authorId: string) => {
    try {
      await blockUser(authorId);
      removePosts((p) => p.authorId === authorId);
      void refresh(); // 친구 관계·받은 요청 수가 바뀜
      showDialog(t('차단했어요'));
    } catch (e) {
      showDialog(t(personErrorMessage(e)));
      if (serverErrorCode(e) === 'not_found') removePosts((p) => p.authorId === authorId); // 그사이 탈퇴한 사람
    }
  };
  const confirmBlock = (post: FeedPost) => {
    showDialog(t('{nickname}님을 차단할까요?', { nickname: post.nickname ?? t('알 수 없는 사용자') }),
      t('서로의 글이 안 보이고, 친구 관계가 끊기고, 친구 요청·좋아요·싫어요도 막혀요. 상대에게는 알리지 않아요.'), [
        { text: t('취소'), style: 'cancel' },
        { text: t('차단하기'), style: 'destructive', onPress: () => void block(post.authorId) },
      ]);
  };

  // ── 신고: 목록에서 빼고, 이어서 그 사람도 차단할 수 있게 ──
  const report = async (post: FeedPost, reason: ReportReason) => {
    setPostBusy(post.id, true);
    try {
      await reportPost(post.id, reason);
      removePosts((p) => p.id === post.id);
      showDialog(t('신고했어요. 운영자가 24시간 안에 확인할게요. 이 글은 이제 안 보여요.'), undefined, [
        { text: t('확인'), style: 'cancel' },
        { text: t('이 사람도 차단'), style: 'destructive', onPress: () => confirmBlock(post) },
      ]);
    } catch (e) {
      showDialog(t(sharingErrorMessage(e)));
      dropIfGone(e, post.id);
    } finally {
      setPostBusy(post.id, false);
    }
  };

  // ── 내 글: 공개 범위 바꾸기 ──
  const audience = async (post: FeedPost, choice: ShareVisibility, team: string | null): Promise<boolean> => {
    const visibility = toServerVisibility(choice);
    if (!visibility) return false;
    const tid = choice === '우리팀만' ? team : null;
    setPostBusy(post.id, true);
    try {
      await changeAudience(post.id, choice, tid);
      const teamName = tid ? teams.find((tm) => tm.id === tid)?.name ?? null : null;
      updatePost(post.id, (p) => ({ ...p, visibility, teamId: tid, teamName }));
      return true;
    } catch (e) {
      showDialog(t(sharingErrorMessage(e)));
      dropIfGone(e, post.id);
      return false;
    } finally {
      setPostBusy(post.id, false);
    }
  };

  // ── 내 글: 나눔 그만하기 ──
  const stopSharing = (post: FeedPost) => {
    showDialog(t('응원을 그만 받을까요?'), t('서버에 올린 녹음과 받은 좋아요·싫어요가 지워져요. 폰의 목표와 녹음은 그대로예요.'), [
      { text: t('취소'), style: 'cancel' },
      {
        text: t('그만하기'), style: 'destructive', onPress: () => {
          void (async () => {
            setPostBusy(post.id, true);
            try {
              await deletePost(post.id);
              removePosts((p) => p.id === post.id);
            } catch (e) {
              if (!dropIfGone(e, post.id)) showDialog(t(sharingErrorMessage(e))); // 이미 없는 글이면 그만한 것과 같음
            } finally {
              setPostBusy(post.id, false);
            }
          })();
        },
      },
    ]);
  };

  // ── 친구·팀 창 ──
  const [friendsOpen, setFriendsOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  // 나눔 준비가 풀리거나(로그아웃·오류) 다른 계정이 되면 창을 닫음 → 다시 준비돼도 저절로 열리지 않게
  const sheetOwner = ready ? userId : null;
  const [sheetsFor, setSheetsFor] = useState(sheetOwner);
  if (sheetsFor !== sheetOwner) {
    setSheetsFor(sheetOwner);
    setFriendsOpen(false);
    setTeamsOpen(false);
  }
  const closeSheet = (close: () => void) => {
    close();
    void reload(); // 차단·친구·팀이 바뀌었을 수 있음
  };

  const changeScope = (sc: FeedScope) => {
    setScope(sc);
    if (sc !== 'team') setTeamPick(ALL_TEAMS);
  };

  const contact = (
    <Pressable onPress={() => { Linking.openURL(`mailto:${CONTACT_EMAIL}`).catch(() => {}); }} accessibilityRole="link" style={s.contact}>
      <CText style={s.contactText}>{t('🚩 신고·문의: {email}', { email: CONTACT_EMAIL })}</CText>
    </Pressable>
  );
  const title = <CText bold style={s.h1} accessibilityRole="header">📣 {t('응원')}</CText>;

  // 나눔 준비가 안 끝났으면: 그 자리에 준비 단계 (SharingGate 는 스크롤이 없어서 감쌈)
  if (!ready) {
    return (
      <View style={s.flex}>
        <ScrollView style={s.inner} contentContainerStyle={s.listPad} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {title}
          {contact}
          <SharingGate notify={showDialog}>{null}</SharingGate>
        </ScrollView>
        {dialogView}
      </View>
    );
  }

  const stats = share.stats;
  const incoming = share.incomingRequests;
  const errorRow = (
    <View style={s.errorRow} accessibilityLiveRegion="polite">
      <CText style={s.errorText}>{t('📡 인터넷 연결을 확인해 주세요')}</CText>
      <CButton small label={t('다시')} color={colors.sky} onPress={retry} />
    </View>
  );
  // 새로고침(첫 쪽)에 실패했는데 예전 글이 남아 있으면 오류 줄을 맨 위에 (맨 아래면 글에 밀려 안 보임)
  const errorOnTop = view?.error === 'first' && posts.length > 0;
  const header = (
    <View>
      <View style={s.topRow}>
        <CButton small label={`${t('👥 친구')}${incoming > 0 ? ` •${incoming}` : ''}`} color={incoming > 0 ? colors.yellow : colors.card}
          accessibilityLabel={incoming > 0 ? `${t('👥 친구')} ${incoming}` : t('👥 친구')} onPress={() => setFriendsOpen(true)} />
        <CButton small label={t('🎺 팀')} color={colors.card} onPress={() => setTeamsOpen(true)} />
        <CButton small label="🔄" color={colors.card} onPress={() => void reload()} disabled={refreshing} accessibilityLabel={t('새로고침')} />
      </View>
      {title}
      {contact}
      {stats && (
        <View style={s.stats}>
          <CText style={s.statsText}>
            {t('👍 {likes}번 응원했어요 · 👎 {left}번 쓸 수 있어요', { likes: stats.likesGiven, left: availableDislikes(stats) })}
          </CText>
          <CText style={s.statsSub}>{t('좋아요 {n}번 더 → 👎 1번 더', { n: likesNeededForNextDislike(stats) })}</CText>
        </View>
      )}
      <OptionChips options={SCOPES.map((o) => ({ id: o.id, label: t(o.label) }))} value={scope} onChange={changeScope} />
      {scope === 'team' && teams.length >= 2 && (
        <OptionChips options={[{ id: ALL_TEAMS, label: t('전체') }, ...teams.map((tm) => ({ id: tm.id, label: `🎺 ${tm.name}` }))]}
          value={teamId ?? ALL_TEAMS} onChange={setTeamPick} />
      )}
      {errorOnTop && errorRow}
      <View style={{ height: 8 }} />
    </View>
  );

  const footer = view?.error && !errorOnTop ? errorRow : view?.next ? (
    <View style={s.footer}>
      {moreLoading ? <ActivityIndicator color={colors.ink} /> : <CButton small label={t('더 보기')} color={colors.card} onPress={() => void loadMore()} />}
    </View>
  ) : undefined;
  const empty = !view ? (
    <View style={s.footer}><ActivityIndicator color={colors.ink} /></View>
  ) : view.error ? undefined : (
    <CText style={s.empty}>{t(EMPTY[scope])}</CText>
  );

  return (
    <View style={s.flex}>
      <View style={s.inner}>
        <FlatList
          renderScrollComponent={renderLockScroll} // 노브를 끄는 동안 목록이 밀리지 않게
          data={posts}
          keyExtractor={(p) => p.id}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.listPad}
          extraData={[playing, status.playing, status.currentTime, status.duration, rate, busy, stats, teams]}
          ListHeaderComponent={header}
          ListEmptyComponent={empty}
          ListFooterComponent={footer}
          onEndReached={() => void loadMore()}
          onEndReachedThreshold={0.5}
          refreshControl={WEB ? undefined : <RefreshControl refreshing={refreshing} onRefresh={() => void reload()} tintColor={colors.ink} />}
          renderItem={({ item, index }) => (
            <FeedCard
              post={item} index={index}
              playing={playing?.id === item.id}
              player={{ playing: status.playing, current: status.currentTime, duration: status.duration, rate }}
              onPlay={() => playToggle(item)} onSkip={skip} onRate={changeRate}
              onReact={(next) => void react(item, next)}
              onReport={(r) => void report(item, r)}
              onReportAvatar={(r) => reportAvatar(item.authorId, r)}
              onBlock={() => confirmBlock(item)}
              onAudience={(choice, team) => audience(item, choice, team)}
              onStopSharing={() => stopSharing(item)}
              stats={stats} busy={!!busy[item.id]}
            />
          )}
        />
      </View>
      {dialogView}
      <FriendsSheet visible={friendsOpen} onClose={() => closeSheet(() => setFriendsOpen(false))} />
      <TeamsSheet visible={teamsOpen} onClose={() => closeSheet(() => setTeamsOpen(false))} />
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  inner: { flex: 1, paddingHorizontal: 16, paddingTop: Platform.select({ web: 24, default: 8 }) },
  listPad: { paddingBottom: 40, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  topRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', justifyContent: 'flex-end', marginBottom: 4 },
  h1: { fontSize: 36, lineHeight: 40, transform: [{ rotate: '-1.5deg' }], marginBottom: 2, alignSelf: 'flex-start' },
  contact: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  contactText: { fontSize: 15, color: colors.inkSoft, textDecorationLine: 'underline' },
  stats: { marginTop: 6, marginBottom: 4 },
  statsText: { fontSize: 17 },
  statsSub: { fontSize: 15, color: colors.inkSoft },
  empty: { fontSize: 18, color: colors.inkSoft, textAlign: 'center', marginTop: 24, paddingHorizontal: 8 },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 16, justifyContent: 'center' },
  errorText: { fontSize: 17 },
  footer: { alignItems: 'center', marginTop: 8, minHeight: 44, justifyContent: 'center' },
});
