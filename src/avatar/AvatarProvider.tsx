// 닉네임 옆 이모지·사진을 앱 전체에 나눠 주는 곳. 화면에서는 <UserAvatar userId> 를 쓰면 알아서 불러옴.
// - 내 것: 이 기기에 저장한 것을 바로 보여 주고, 서버 것과 맞춤 (다른 기기에서 바꿨을 수 있음)
// - 다른 사람 것: 화면에 나온 사람만 모아서 한 번에 물어봄 (5분 동안 다시 안 물어봄, 폰에 저장 안 함)
// 응원 기능이 꺼져 있거나 로그인하지 않았으면 아무 일도 안 함.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, ReactNode, useCallback, useContext, useEffect, useEffectEvent, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import type { ReportReason } from '../sharing/rules';
import { useShare } from '../sharing/ShareProvider';
import { loadSetting, saveSetting } from '../storage';
import { clearServerAvatar, downloadMyPhoto, getMyAvatar, getPeopleAvatars, reportAvatar, saveServerAvatar } from './api';
import {
  avatarKey, needsPerson, parseLocalAvatar, personBatches, resolveAvatar, shownOf, toServerAudience,
  type AvatarAudience, type LocalAvatar, type MyAvatar, type PersonAvatar, type Picture, type ServerAvatar, type Shown,
} from './avatar';

type Avatars = {
  mine: MyAvatar | null; // 내 것 (없으면 null)
  shownFor: (userId: string) => Shown | null; // 화면에 그릴 것. 나 자신도 됨
  want: (userId: string) => void; // 이 사람 것이 필요해요 (모아서 물어봄)
  round: number; // 앱을 다시 켜거나 목록을 새로고침할 때마다 커짐 → 화면에 있는 사람들을 다시 물어볼 때
  recheck: (now?: boolean) => void; // now: 손으로 새로고침 → 5분이 안 됐어도 다시 물어봄
  save: (picture: Picture, audience: AvatarAudience) => Promise<void>; // 실패하면 던짐
  remove: () => Promise<void>; // 실패하면 던짐
  report: (userId: string, reason: ReportReason) => Promise<void>; // 실패하면 던짐
};

const AvatarContext = createContext<Avatars | null>(null);

export function useAvatars(): Avatars {
  const v = useContext(AvatarContext);
  if (!v) throw new Error('useAvatars 는 AvatarProvider 안에서만 쓸 수 있어요');
  return v;
}

/** 누구 것인지(userId)와 함께 보관 → 로그인한 사람이 바뀌면 자동으로 무효. server: undefined = 아직 모름 */
type Mine = { userId: string; local: LocalAvatar | null; server: ServerAvatar | null | undefined };
type People = { userId: string; map: Record<string, PersonAvatar> };

const hasContent = (s: ServerAvatar | null | undefined) => !!s && (s.emoji !== null || s.path !== null);
const ASK_DELAY_MS = 60; // 목록이 그려지는 동안 나온 사람들을 모으는 시간

export function AvatarProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const share = useShare();
  const userId = share.enabled ? auth.userId : null;
  const ready = !!userId && share.gate === 'ready';

  const [mineAll, setMineAll] = useState<Mine | null>(null);
  const [peopleAll, setPeopleAll] = useState<People | null>(null);
  const [round, setRound] = useState(0);
  const staleBefore = useRef(0);
  const recheck = useCallback((now = false) => {
    if (now) staleBefore.current = Date.now();
    setRound((n) => n + 1);
  }, []);

  const mineState = mineAll && mineAll.userId === userId ? mineAll : null;
  const mine = useMemo(() => (mineState ? resolveAvatar(mineState.local, mineState.server) : null), [mineState]);

  // 비동기로 일하는 동안 로그인한 사람이 바뀌었는지, 내 것을 그 사이 바꿨는지 보려고
  const userRef = useRef(userId);
  const mineSeq = useRef(0);
  const peopleRef = useRef<People | null>(null);
  useEffect(() => { userRef.current = userId; }, [userId]);
  useEffect(() => { peopleRef.current = peopleAll; }, [peopleAll]);

  // ── 내 것 ──
  // 이 기기에 저장한 것 먼저
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    void loadSetting(avatarKey(userId), parseLocalAvatar).then((local) => {
      // 그 사이 서버 답이 먼저 왔으면 서버 것은 그대로 둠
      if (!cancelled) setMineAll((m) => (m?.userId === userId ? { ...m, local: m.local ?? local } : { userId, local, server: undefined }));
    });
    return () => { cancelled = true; };
  }, [userId]);

  // 서버 것 (응원 준비가 끝났을 때, 앱을 다시 켤 때마다). 못 받으면 이 기기 것을 계속 보여 줌
  const syncMine = useCallback(async () => {
    if (!userId) return;
    const my = ++mineSeq.current;
    const server = await getMyAvatar();
    if (mineSeq.current !== my || userRef.current !== userId) return;
    setMineAll((m) => (m?.userId === userId ? { ...m, server } : { userId, local: null, server }));
  }, [userId]);
  useEffect(() => {
    if (ready) syncMine().catch(() => {});
  }, [ready, round, syncMine]);

  // 다른 기기에서 올린 사진이면 받아서 이 기기에도 저장
  const remotePath = mine?.remotePath ?? null;
  const keepPhoto = useEffectEvent((owner: string, path: string, photo: string) => {
    if (userRef.current !== owner || !mine || mine.remotePath !== path) return;
    const local: LocalAvatar = { picture: { photo }, audience: mine.audience, path };
    setMineAll((m) => (m?.userId === owner ? { ...m, local } : m));
    saveSetting(avatarKey(owner), local).catch(() => {});
  });
  useEffect(() => {
    if (!userId || !remotePath) return;
    downloadMyPhoto(remotePath).then((photo) => { if (photo) keepPhoto(userId, remotePath, photo); }).catch(() => {}); // 다음에 켤 때 다시
  }, [userId, remotePath, round]);

  const save = useCallback(async (picture: Picture, audience: AvatarAudience) => {
    if (!userId) throw new Error('not_signed_in');
    const now = mineState;
    const to = toServerAudience(audience);
    mineSeq.current++; // 지금 오고 있는 예전 답은 버림
    try {
      let path: string | null = null;
      if (to) {
        const same = now?.local && 'photo' in now.local.picture && 'photo' in picture && now.local.picture.photo === picture.photo
          && now.local.path && now.local.path === now.server?.path ? now.local.path : null;
        path = await saveServerAvatar(userId, picture, to, same);
      } else if (now?.server === undefined || hasContent(now.server)) {
        await clearServerAvatar(userId); // '나만': 서버에 있던 것부터 내림 (못 내리면 저장하지 않고 알려 줌)
      }
      const local: LocalAvatar = { picture, audience, ...(path ? { path } : {}) };
      const hidden = now?.server?.hidden ?? false;
      const server: ServerAvatar | null = to ? { emoji: 'emoji' in picture ? picture.emoji : null, path, audience: to, hidden }
        : hidden ? { emoji: null, path: null, audience: 'team', hidden } : null;
      mineSeq.current++;
      if (userRef.current === userId) setMineAll({ userId, local, server });
      const stored = saveSetting(avatarKey(userId), local);
      await (to ? stored.catch(() => {}) : stored); // 서버에 있으면 이 기기에 못 적어도 다음에 다시 받음
    } catch (e) {
      syncMine().catch(() => {}); // 답만 늦고 서버에는 됐을 수 있음 → 지금 상태를 다시 받음
      throw e;
    }
  }, [userId, mineState, syncMine]);

  const remove = useCallback(async () => {
    if (!userId) return;
    mineSeq.current++;
    if (mineState?.server === undefined || hasContent(mineState.server)) await clearServerAvatar(userId);
    await AsyncStorage.removeItem(avatarKey(userId));
    mineSeq.current++;
    if (userRef.current !== userId) return;
    const hidden = mineState?.server?.hidden ?? false;
    setMineAll({ userId, local: null, server: hidden ? { emoji: null, path: null, audience: 'team', hidden } : null });
  }, [userId, mineState]);

  // ── 다른 사람 것 ──
  const queue = useRef(new Set<string>());
  const asking = useRef(new Set<string>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const merge = useCallback((owner: string, add: Record<string, PersonAvatar>) => {
    if (userRef.current !== owner) return;
    setPeopleAll((p) => ({ userId: owner, map: { ...(p?.userId === owner ? p.map : {}), ...add } }));
  }, []);

  const want = useCallback((id: string) => {
    if (!ready || !userId || id === userId) return;
    queue.current.add(id);
    timer.current ??= setTimeout(() => {
      timer.current = null;
      const had = peopleRef.current?.userId === userId ? peopleRef.current.map : {};
      const ids = [...queue.current].filter((x) => !asking.current.has(x) && needsPerson(had[x], Date.now(), staleBefore.current));
      queue.current.clear();
      if (userRef.current !== userId) return;
      for (const batch of personBatches(ids)) {
        for (const x of batch) asking.current.add(x);
        getPeopleAvatars(batch, had).then((got) => merge(userId, got)).catch(() => {}) // 못 받으면 다음 새로고침 때 다시
          .finally(() => { for (const x of batch) asking.current.delete(x); });
      }
    }, ASK_DELAY_MS);
  }, [ready, userId, merge]);
  // 로그인한 사람이 바뀌면 모으던 것도 버림
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    queue.current.clear();
    asking.current.clear();
  }, [userId]);

  const report = useCallback(async (id: string, reason: ReportReason) => {
    if (!userId) throw new Error('not_signed_in');
    await reportAvatar(id, reason);
    merge(userId, { [id]: { shown: null, at: Date.now() } }); // 신고한 사람에게는 바로 안 보임 (서버도 같은 규칙)
  }, [userId, merge]);

  // 앱이 다시 화면에 나오면 다시 확인
  useEffect(() => {
    if (!userId) return;
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') recheck(); });
    return () => sub.remove();
  }, [userId, recheck]);

  const people = peopleAll && peopleAll.userId === userId ? peopleAll.map : null;
  const shownFor = useCallback((id: string): Shown | null => {
    if (id === userId) return mine?.picture ? shownOf(mine.picture) : null;
    return people?.[id]?.shown ?? null;
  }, [userId, mine, people]);

  const value = useMemo<Avatars>(() => ({ mine, shownFor, want, round, recheck, save, remove, report }),
    [mine, shownFor, want, round, recheck, save, remove, report]);
  return <AvatarContext.Provider value={value}>{children}</AvatarContext.Provider>;
}
