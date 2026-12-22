// 1.1 나눔 상태를 앱 전체에 나눠 주는 곳. 화면에서는 useShare() 로 꺼내 씀.
// - 나눔 준비 단계(gate): (앱 업데이트) → 나이 → 보호자 동의 → 로그인 → 나눔 약속 → 닉네임 → 준비 끝(ready)
// - 폰에 저장: 나이 답(제한이 풀리는 날만), 보호자 동의 토큰(30분)
// - 서버에서 불러옴: 나눔 준비 상태, 내 좋아요·싫어요 통계, 내 팀, 받은 친구 요청 수
// SHARING_ENABLED 가 꺼져 있거나 서버 설정(.env)이 없으면 아무 일도 안 함 (1.0과 똑같이).
// 약속 문서: supabase/SHARING.md §C.3
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '../auth/AuthProvider';
import { SHARING_ENABLED } from '../features';
import type { ReactionStats } from '../feedbackRule';
import { dayKey } from '../practice';
import { loadSetting, saveSetting } from '../storage';
import {
  acceptTerms as apiAcceptTerms, clearAudioUrls, getReactionStats, getSharingStatus, listFriends, listMyTeams, registerMember, type Team,
} from './api';
import { appOutdatedSeen, onAppOutdated, serverErrorCode } from './errors';
import {
  ageToKeep, CONSENT_TOKEN_KEY, CONSENT_TOKEN_MS, LOCAL_AGE_KEY, parseLocalAge, parseStoredToken, registerToken, sharingGate,
  type GateStep, type LocalAge, type SharingStatus, type StoredToken,
} from './rules';

export type Sharing = {
  enabled: boolean; // 나눔 스위치 켜짐 + 서버 설정 있음
  gate: GateStep; // 지금 나눔 준비 단계
  appOutdated: boolean; // 서버가 'app_outdated' 라고 함 → 앱을 업데이트해야 나눔을 쓸 수 있음 (이번 실행 동안 계속)
  status: SharingStatus | null; // 서버가 알려 준 내 나눔 준비 상태 (로그인 안 했거나 아직 모르면 null)
  statusError: boolean; // 나눔 상태를 못 불러옴 (인터넷 등)
  localAge: LocalAge | null; // 폰에 저장한 나이 답
  saveLocalAge: (a: LocalAge | null) => Promise<void>; // null 이면 지움
  consentToken: string | null; // 보호자 동의 토큰 (30분 지나면 자동으로 null)
  setConsentToken: (t: string | null) => Promise<void>;
  stats: ReactionStats | null; // 내 좋아요·싫어요 통계
  setStats: (s: ReactionStats) => void;
  teams: Team[];
  incomingRequests: number; // 받은 친구 요청 수 (함께 탭 배지)
  refresh: () => Promise<void>; // 상태 → (준비 끝났으면) 통계·팀·친구 요청 수. 실패해도 던지지 않음
  register: () => Promise<void>; // 나눔 약속(가입). 실패하면 던짐 → 화면이 sharingErrorMessage 로 안내
  acceptTerms: () => Promise<void>; // 바뀐 약관에 다시 동의. 실패하면 던짐
};

const ShareContext = createContext<Sharing | null>(null);

export function useShare(): Sharing {
  const v = useContext(ShareContext);
  if (!v) throw new Error('useShare 는 ShareProvider 안에서만 쓸 수 있어요');
  return v;
}

/** 서버에서 불러온 것들. 누구 것인지(userId)와 함께 보관 → 다른 사람으로 바뀌면 자동으로 무효 */
type Loaded = {
  userId: string;
  status: SharingStatus | null;
  error: boolean; // 마지막으로 상태를 못 불러옴
  stats: ReactionStats | null;
  teams: Team[];
  incoming: number;
};
const empty = (userId: string): Loaded => ({ userId, status: null, error: false, stats: null, teams: [], incoming: 0 });

/** 이 상태면 준비가 끝났나 (가입한 계정이라 나이·토큰은 상관없음) */
const isReady = (status: SharingStatus, at: number) => sharingGate({
  configured: true, authReady: true, appOutdated: false, signedIn: true, status, statusError: false, localAge: null, consentToken: null,
  today: dayKey(new Date(at)), now: new Date(at).toISOString(),
}) === 'ready';

const NO_TEAMS: Team[] = [];

export function ShareProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const enabled = SHARING_ENABLED && auth.configured;
  const userId = enabled ? auth.userId : null;

  const [localLoaded, setLocalLoaded] = useState(false);
  const [localAge, setLocalAge] = useState<LocalAge | null>(null);
  const [token, setToken] = useState<StoredToken | null>(null);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // 게이트 계산용 시각 (정지가 끝났는지, 토큰이 지났는지, 오늘 날짜). 새로고침·앱 다시 켜기·토큰 만료 때 갱신
  const [clock, setClock] = useState(() => Date.now());
  // 서버가 한 번이라도 'app_outdated' 라고 하면 이번 실행 동안 계속 true
  const [appOutdated, setAppOutdated] = useState(() => appOutdatedSeen());
  useEffect(() => onAppOutdated(() => setAppOutdated(true)), []);

  // 지금 로그인한 사람 + 몇 번째 새로고침인지: 늦게 온 예전 답이 새 답을 덮지 않게
  const userRef = useRef<string | null>(userId);
  const seqRef = useRef(0);
  // 새로고침(비동기)에서 지금 토큰·나이 답이 있는지 보려고
  const tokenRef = useRef<StoredToken | null>(null);
  const ageRef = useRef<LocalAge | null>(null);
  useEffect(() => { tokenRef.current = token; ageRef.current = localAge; }, [token, localAge]);

  // 폰에 저장한 나이 답·보호자 토큰 불러오기 (깨졌거나 시간이 지난 토큰은 버림)
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.all([
      loadSetting(LOCAL_AGE_KEY, parseLocalAge),
      loadSetting(CONSENT_TOKEN_KEY, (raw) => parseStoredToken(raw, new Date().toISOString())),
    ]).then(([age, tok]) => {
      if (cancelled) return;
      setLocalAge(age);
      setToken(tok);
      setLocalLoaded(true);
    });
    return () => { cancelled = true; };
  }, [enabled]);

  // 토큰이 끝나는 순간 다시 그려서 null 로 보이게
  useEffect(() => {
    if (!token) return;
    const left = Date.parse(token.expiresAt) - Date.now();
    const timer = setTimeout(() => setClock(Date.now()), Math.max(0, left) + 100);
    return () => clearTimeout(timer);
  }, [token]);

  const saveLocalAge = useCallback(async (a: LocalAge | null) => {
    setLocalAge(a);
    try {
      if (a) await saveSetting(LOCAL_AGE_KEY, a);
      else await AsyncStorage.removeItem(LOCAL_AGE_KEY);
    } catch {
      // 저장에 실패해도 이번 실행 동안은 화면 상태로 계속
    }
  }, []);

  const setConsentToken = useCallback(async (t: string | null) => {
    const rec = t ? { token: t, expiresAt: new Date(Date.now() + CONSENT_TOKEN_MS).toISOString() } : null;
    setToken(rec);
    setClock(Date.now());
    try {
      if (rec) await saveSetting(CONSENT_TOKEN_KEY, rec);
      else await AsyncStorage.removeItem(CONSENT_TOKEN_KEY);
    } catch {
      // 위와 같음
    }
  }, []);

  /** 만 14세 이상 답 지우기 (같은 폰을 쓰는 동생에게 다시 물어보게). 만 14세 미만 답은 남김 */
  const dropAdultAge = useCallback(async () => {
    if (ageRef.current && !ageToKeep(ageRef.current, dayKey(new Date()))) await saveLocalAge(null);
  }, [saveLocalAge]);

  const refresh = useCallback(async () => {
    if (!enabled || !userId) return;
    const seq = ++seqRef.current;
    const current = () => seqRef.current === seq && userRef.current === userId;
    let status: SharingStatus;
    try {
      status = await getSharingStatus();
    } catch {
      if (!current()) return;
      // 예전에 받은 상태가 있으면 그대로 두고(잠깐 인터넷이 끊긴 경우), 처음부터 못 받았으면 오류 화면
      setLoaded((l) => (l && l.userId === userId ? { ...l, error: true } : { ...empty(userId), error: true }));
      return;
    }
    if (!current()) return;
    const at = Date.now();
    setClock(at);
    setLoaded((l) => ({ ...(l && l.userId === userId ? l : empty(userId)), status, error: false }));
    // 이미 가입한 계정으로 로그인했으면 보호자 토큰은 필요 없음 → 버림 (남겨 두면 30분 안에 다른 새 계정이 쓸 수 있음)
    if (status.registered && tokenRef.current) void setConsentToken(null);
    // 나이 답도 이제 필요 없음 → 로그아웃한 뒤 다른 사람이 새로 가입할 때 다시 물어봄
    if (status.registered) void dropAdultAge();
    if (!isReady(status, at)) return;
    // 준비가 끝난 사람만: 통계·팀·받은 친구 요청 수 (하나가 실패해도 나머지는 반영, 실패한 것은 예전 값 유지)
    const [st, tm, fr] = await Promise.allSettled([getReactionStats(), listMyTeams(), listFriends()]);
    if (!current()) return;
    setLoaded((l) => {
      if (!l || l.userId !== userId) return l;
      return {
        ...l,
        stats: st.status === 'fulfilled' ? st.value : l.stats,
        teams: tm.status === 'fulfilled' ? tm.value : l.teams,
        incoming: fr.status === 'fulfilled' ? fr.value.filter((f) => f.state === 'incoming').length : l.incoming,
      };
    });
  }, [enabled, userId, setConsentToken, dropAdultAge]);

  // 로그인한 사람이 바뀌면: 예전 사람의 재생 주소를 잊고 새로 불러옴
  // (보호자 토큰은 그대로: 아이가 로그인하는 순간이 바로 사람이 바뀌는 때라서)
  // 로그아웃·탈퇴하면(가입을 다 안 마쳤어도) 만 14세 이상 답을 지움
  useEffect(() => {
    const before = userRef.current;
    userRef.current = userId;
    if (!enabled) return;
    clearAudioUrls();
    if (userId) void refresh();
    else if (before) void dropAdultAge();
  }, [enabled, userId, refresh, dropAdultAge]);

  // 앱이 다시 화면에 나오면 새로고침
  useEffect(() => {
    if (!enabled) return;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      setClock(Date.now());
      void refresh();
    });
    return () => sub.remove();
  }, [enabled, refresh]);

  const mine = loaded && userId && loaded.userId === userId ? loaded : null;
  const status = mine?.status ?? null;
  const statusError = !!mine?.error && !status;
  const consentToken = token && Date.parse(token.expiresAt) > clock ? token.token : null;
  const today = dayKey(new Date(clock));

  const gate: GateStep = enabled && !localLoaded ? 'loading' : sharingGate({
    configured: enabled, authReady: auth.ready, appOutdated, signedIn: !!userId, status, statusError, localAge, consentToken,
    today, now: new Date(clock).toISOString(),
  });

  const setStats = useCallback((s: ReactionStats) => {
    setLoaded((l) => (l && l.userId === userRef.current ? { ...l, stats: s } : l));
  }, []);

  const register = useCallback(async () => {
    // 토큰은 누르는 순간 다시 고름. 만 14세 미만 답이면 토큰 없이(null)는 절대 가입하지 않음 (서버가 어른으로 만듦)
    const pick = registerToken(localAge, token, dayKey(new Date()), Date.now());
    if ('error' in pick) {
      if (pick.error === 'age_missing') return; // 나이 답이 사라짐 → 게이트가 나이 단계를 보여 줌
      await setConsentToken(null); // 보호자 단계로 돌아감
      throw new Error('consent_invalid');
    }
    try {
      await registerMember(pick.token);
    } catch (e) {
      const code = serverErrorCode(e);
      // 토큰이 지났거나 이미 썼거나 미성년 가입이 멈춤 → 토큰을 버려 보호자 단계로 돌아감
      if (code === 'consent_invalid' || code === 'minors_closed') await setConsentToken(null);
      // 이미 가입한 계정(다른 기기에서 먼저 함 등)은 실패가 아님: 상태만 새로 받음
      if (code !== 'already_registered') throw e;
    }
    await setConsentToken(null);
    await dropAdultAge();
    await refresh();
  }, [token, localAge, setConsentToken, dropAdultAge, refresh]);

  const acceptTerms = useCallback(async () => {
    await apiAcceptTerms();
    await refresh();
  }, [refresh]);

  const value = useMemo<Sharing>(() => ({
    enabled, gate, appOutdated, status, statusError, localAge, saveLocalAge, consentToken, setConsentToken,
    stats: mine?.stats ?? null, setStats, teams: mine?.teams ?? NO_TEAMS, incomingRequests: mine?.incoming ?? 0,
    refresh, register, acceptTerms,
  }), [
    enabled, gate, appOutdated, status, statusError, localAge, saveLocalAge, consentToken, setConsentToken, mine, setStats, refresh,
    register, acceptTerms,
  ]);

  return <ShareContext.Provider value={value}>{children}</ShareContext.Provider>;
}
