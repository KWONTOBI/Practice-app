// Supabase(서버) 연결. 주소와 공개 키는 .env 파일에서 읽음 (깃에는 안 올림).
// .env 가 없거나 잘못되면 supabase = null → 앱은 로그인 없이 그대로 동작.
import 'react-native-url-polyfill/auto'; // 휴대폰에서 URL 기능을 채워 줌 (Supabase 필요)
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { AppState, Platform } from 'react-native';

// 주의: Expo 는 process.env.EXPO_PUBLIC_... 를 이렇게 "그대로" 써야 값을 넣어 줌
const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

function create(): SupabaseClient | null {
  if (!url || !key) return null;
  try {
    return createClient(url, key, {
      auth: {
        // 휴대폰은 AsyncStorage 에 로그인 상태 저장, 웹은 기본(localStorage)
        ...(Platform.OS !== 'web' ? { storage: AsyncStorage } : {}),
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    });
  } catch {
    return null; // 주소를 잘못 붙여 넣었어도 앱이 꺼지지 않게
  }
}

export const supabase = create();
export const isConfigured = supabase !== null;

// 휴대폰에서는 앱이 화면에 있을 때만 로그인 토큰을 자동 갱신 (배터리·오류 방지)
if (supabase && Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/**
 * 1.1 나눔: 보호자 동의용 "두 번째" 연결. 같은 폰에서 보호자가 자기 이메일로 잠깐 로그인할 때만 씀.
 * 로그인 상태를 저장하지 않아서(메모리에만) 아이의 로그인과 섞이지 않음. 설정이 안 됐으면 null.
 */
export function createGuardianClient(): SupabaseClient | null {
  if (!url || !key || !supabase) return null;
  try {
    return createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'practice-app/guardian' },
    });
  } catch {
    return null;
  }
}
