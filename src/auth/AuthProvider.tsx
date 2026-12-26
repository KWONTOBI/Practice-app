// 로그인 상태를 앱 전체에 나눠 주는 곳. 화면에서는 useAuth() 로 꺼내 씀.
// 함수들은 실패하면 오류를 던지고, 화면이 authErrorMessage 로 한국어 안내를 보여 줌.
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { avatarKey } from '../avatar/avatar';
import { SHARING_ENABLED } from '../features';
import { removeAllMyFiles } from '../sharing/api';
import { isConfigured, supabase } from './supabase';
import { parseProfile, Profile } from './profile';

type Auth = {
  configured: boolean; // .env 에 서버 주소가 있는지
  ready: boolean; // 저장된 로그인 상태를 다 불러왔는지
  email: string | null; // 로그인했으면 이메일
  userId: string | null; // 로그인했으면 계정 id (1.1 나눔: 내가 나눈 목표인지 확인용)
  profile: Profile | null;
  profileLoading: boolean;
  profileError: boolean; // 프로필을 못 불러옴 (인터넷 등)
  // createUser: false 면 이미 있는 계정만 (없으면 Supabase 가 'otp_disabled' 오류 → isNoAccountError). 기본 true (처음이면 가입)
  sendCode: (email: string, o?: { createUser?: boolean }) => Promise<void>;
  verifyCode: (email: string, code: string) => Promise<void>;
  saveProfile: (p: Profile) => Promise<void>;
  reloadProfile: () => void;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
};

const AuthContext = createContext<Auth | null>(null);

export function useAuth(): Auth {
  const v = useContext(AuthContext);
  if (!v) throw new Error('useAuth 는 AuthProvider 안에서만 쓸 수 있어요');
  return v;
}

function need() {
  if (!supabase) throw new Error('서버가 연결되지 않았어요');
  return supabase;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setSessionReady] = useState(false);
  // 불러온 프로필을 "누구 것인지"와 함께 보관 → 다른 사람으로 바뀌면 자동으로 무효
  const [loaded, setLoaded] = useState<{ userId: string; profile: Profile | null; error: boolean } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const userId = session?.user.id ?? null;

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setSessionReady(true); }).catch(() => setSessionReady(true));
    // 주의: 이 콜백 안에서는 다른 supabase 함수를 기다리면(await) 멈출 수 있어서 상태만 바꿈
    const { data } = supabase.auth.onAuthStateChange((_event, s) => { setSession(s); setSessionReady(true); });
    return () => data.subscription.unsubscribe();
  }, []);

  // 로그인한 사람이 바뀌면 그 사람 프로필 불러오기
  useEffect(() => {
    if (!supabase || !userId) return;
    let cancelled = false;
    supabase.from('profiles').select('nickname, instrument').eq('id', userId).maybeSingle()
      .then(({ data, error }) => { if (!cancelled) setLoaded({ userId, profile: parseProfile(data), error: !!error }); });
    return () => { cancelled = true; };
  }, [userId, reloadKey]);

  const mine = loaded && loaded.userId === userId ? loaded : null;

  const sendCode = useCallback(async (email: string, o?: { createUser?: boolean }) => {
    const { error } = await need().auth.signInWithOtp({ email, options: { shouldCreateUser: o?.createUser ?? true } });
    if (error) throw error;
  }, []);

  const verifyCode = useCallback(async (email: string, code: string) => {
    const { error } = await need().auth.verifyOtp({ email, token: code, type: 'email' });
    if (error) throw error;
  }, []);

  const saveProfile = useCallback(async (p: Profile) => {
    if (!userId) throw new Error('로그인이 필요해요');
    const { data, error } = await need().from('profiles')
      .upsert({ id: userId, nickname: p.nickname, instrument: p.instrument }, { onConflict: 'id' })
      .select('nickname, instrument').single();
    if (error) throw error;
    setLoaded({ userId, profile: parseProfile(data) ?? p, error: false });
  }, [userId]);

  const reloadProfile = useCallback(() => { setLoaded(null); setReloadKey((k) => k + 1); }, []);

  // 로그아웃은 "이 기기만" (다른 기기 로그인은 그대로)
  const signOut = useCallback(async () => {
    const { error } = await need().auth.signOut({ scope: 'local' });
    setLoaded(null);
    if (error) throw error;
  }, []);

  // 회원 탈퇴: 서버 함수가 계정+프로필을 지우고, 이 기기의 로그인 기록도 지움
  // 1.1 나눔: 그 전에 내 녹음 파일과 프로필 사진을 먼저 지움 (서버 SQL은 파일을 못 지움). 실패해도 탈퇴는 진행
  const deleteAccount = useCallback(async () => {
    const client = need();
    if (SHARING_ENABLED) await removeAllMyFiles().catch(() => {});
    const { error } = await client.rpc('delete_my_account');
    if (error) throw error;
    if (userId) await AsyncStorage.removeItem(avatarKey(userId)).catch(() => {}); // 이 기기에 저장한 프로필 이모지·사진
    await client.auth.signOut({ scope: 'local' }).catch(() => {});
    setSession(null);
    setLoaded(null);
  }, [userId]);

  const value = useMemo<Auth>(() => ({
    configured: isConfigured,
    ready: !isConfigured || sessionReady,
    email: session?.user.email ?? null,
    userId,
    profile: mine?.profile ?? null,
    profileLoading: !!userId && !mine,
    profileError: !!mine?.error,
    sendCode, verifyCode, saveProfile, reloadProfile, signOut, deleteAccount,
  }), [session, sessionReady, userId, mine, sendCode, verifyCode, saveProfile, reloadProfile, signOut, deleteAccount]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
