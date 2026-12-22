// 1.1 나눔: 만 14세 미만 보호자 동의. 보호자가 같은 폰에서 "두 번째 연결"(createGuardianClient)로
// 보호자 이메일 인증번호를 확인하면, 서버가 30분짜리 1회용 토큰을 줌 → 아이가 가입할 때 씀 (supabase/SHARING.md §2-1).
import type { SupabaseClient } from '@supabase/supabase-js';
import { noteServerError, withTimeout } from './errors';
import { CONSENT_VERSION, RPC_TIMEOUT_MS } from './rules';

/** 보호자 이메일로 인증번호 보내기 (처음이면 "보호자 전용" 임시 계정이 만들어지고, 토큰을 쓸 때 서버가 지움) */
export async function sendGuardianCode(g: SupabaseClient, email: string): Promise<void> {
  const { error } = await g.auth.signInWithOtp({ email, options: { shouldCreateUser: true, data: { guardian_only: true } } });
  if (error) throw error;
}

/** 인증번호 확인 → 동의 토큰 받기. 성공·실패와 상관없이 보호자 로그인은 이 기기에서만 지움 ('global' 아님) */
export async function confirmGuardianConsent(g: SupabaseClient, email: string, code: string, childBirthYm: string): Promise<string> {
  try {
    const { error } = await g.auth.verifyOtp({ email, token: code, type: 'email' });
    if (error) throw error;
    const token = await withTimeout(RPC_TIMEOUT_MS, async (signal) => {
      const { data, error: rpcError } = await g
        .rpc('create_guardian_consent', { p_child_birth_ym: childBirthYm, p_consent_version: CONSENT_VERSION })
        .abortSignal(signal);
      if (rpcError) {
        noteServerError(rpcError); // 'app_outdated' (동의 버전이 낡음) → 앱 업데이트 안내
        throw rpcError;
      }
      return data as unknown;
    });
    if (typeof token !== 'string' || token.length === 0) throw new Error('bad_response');
    return token;
  } finally {
    await g.auth.signOut({ scope: 'local' }).catch(() => {});
  }
}
