// 로그인·프로필 계산 로직 (화면·서버와 떨어진 순수 함수라 node 로 바로 테스트 가능)
import { currentInstrumentName, INSTRUMENTS, OTHER_INSTRUMENT } from '../goals.ts';
import { koT, msg, type Translate } from '../i18n/fill.ts';
import type { Msg } from '../i18n/messages.ts';

export type Profile = { nickname: string; instrument: string };

/** 인증번호 다시 받기까지 기다리는 시간 (Supabase 기본 제한도 60초) */
export const RESEND_SECONDS = 60;
export const NICKNAME_MIN = 2;
export const NICKNAME_MAX = 12;
export const INSTRUMENT_MAX = 20;
// 서버(supabase/migrations/..._profiles.sql)의 nickname_format 과 똑같은 규칙
const NICKNAME_RE = /^[가-힣A-Za-z0-9_]{2,12}$/;
// 휴대폰 번호 모양 (서버 check_text 엄격 검사와 같음: 닉네임에는 - . 공백이 없으니 숫자가 이어진 것만, 나라 번호 82 도).
// 서버(profiles_guard)처럼 밑줄(_)을 뺀 뒤 봄 → 010_1234_5678 도 막힘
const PHONE_RE = /(^|[^0-9])(01[016789][0-9]{7,8}|820?10[0-9]{8})/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** 이메일 정리: 앞뒤 공백 빼고 소문자로. 모양이 이상하면 null */
export function cleanEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  return e.length <= 254 && EMAIL_RE.test(e) ? e : null;
}

/** 인증번호 정리: 숫자만 남김 (복사할 때 섞인 공백·하이픈 제거). 6~10자리가 아니면 null */
export function cleanCode(raw: string): string | null {
  const d = raw.replace(/\D/g, '');
  return d.length >= 6 && d.length <= 10 ? d : null;
}

/** 닉네임 검사: 문제가 있으면 안내 문구(t로 번역), 괜찮으면 null */
export function validateNickname(raw: string, t: Translate = koT): string | null {
  const n = raw.trim();
  if (n.length < NICKNAME_MIN) return t('닉네임은 {n}글자 이상이에요', { n: NICKNAME_MIN });
  if (n.length > NICKNAME_MAX) return t('닉네임은 {n}글자까지예요', { n: NICKNAME_MAX });
  if (!NICKNAME_RE.test(n)) return t('닉네임은 한글·영문·숫자·밑줄(_)만 쓸 수 있어요 (띄어쓰기 X)');
  if (PHONE_RE.test(n.replace(/_/g, ''))) return t('전화번호처럼 보이는 닉네임은 쓸 수 없어요');
  return null;
}

/** 칩에서 고른 악기 + '기타'일 때 직접 적은 이름 → 저장할 악기 이름. 비었으면 null */
export function pickInstrument(choice: string, custom: string): string | null {
  const v = (choice === OTHER_INSTRUMENT ? custom : choice).replace(/\s+/g, ' ').trim().slice(0, INSTRUMENT_MAX).trim();
  return v ? v : null;
}

/** 저장된 악기 이름 → 칩 선택 + 직접 입력칸 (프로필 고칠 때) */
export function splitInstrument(instrument: string): { choice: string; custom: string } {
  if (instrument === OTHER_INSTRUMENT) return { choice: OTHER_INSTRUMENT, custom: '' };
  return (INSTRUMENTS as readonly string[]).includes(instrument)
    ? { choice: instrument, custom: '' }
    : { choice: OTHER_INSTRUMENT, custom: instrument };
}

/** 서버에서 받은 줄 → Profile (모양이 이상하면 null) */
export function parseProfile(row: unknown): Profile | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r.nickname !== 'string' || typeof r.instrument !== 'string') return null;
  return { nickname: r.nickname, instrument: currentInstrumentName(r.instrument) };
}

/** 인증번호를 보낸 시각(ms) → 다시 받기까지 남은 초 (0이면 바로 가능) */
export function resendLeft(sentAt: number | null, now: number): number {
  if (sentAt === null) return 0;
  return Math.max(0, Math.ceil(RESEND_SECONDS - (now - sentAt) / 1000));
}

/** Supabase 가 준 오류 → 사용자에게 보여줄 쉬운 안내 (한국어 원문 = 번역 키, 화면에서 t()로 번역) */
export function authErrorMessage(err: unknown): Msg {
  const e = (err && typeof err === 'object' ? err : {}) as { code?: unknown; status?: unknown; message?: unknown; name?: unknown };
  const code = typeof e.code === 'string' ? e.code : '';
  const text = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  if (code === '23505') return msg('이미 누가 쓰고 있는 닉네임이에요. 다른 걸로 골라 주세요');
  if (code === '23514') return msg('닉네임은 한글·영문·숫자·밑줄(_) 2~12자, 악기는 20자까지예요');
  if (code === '42501') return msg('권한이 없어요. 다시 로그인해 주세요');
  if (code === 'otp_expired' || text.includes('expired') || (text.includes('invalid') && text.includes('token'))) {
    return msg('인증번호가 틀렸거나 시간이 지났어요. 다시 확인하거나 새로 받아 주세요');
  }
  if (e.status === 429 || code.includes('rate_limit') || text.includes('rate limit')) {
    return msg('요청이 너무 많아요. 잠시(1분쯤) 뒤에 다시 해 주세요');
  }
  if (code === 'email_address_invalid' || (text.includes('invalid') && text.includes('email'))) return msg('이메일 주소를 다시 확인해 주세요');
  // Supabase 기본 메일 발송은 프로젝트 팀원 이메일로만 보내짐 (실제 메일 서버 연결 전까지)
  if (code === 'email_address_not_authorized') return msg('아직 이 이메일로는 보낼 수 없어요 (지금은 Supabase 가입 이메일로만 테스트 가능)');
  if (code === 'signup_disabled' || code === 'otp_disabled') return msg('지금은 새로 가입할 수 없어요');
  if (e.name === 'AuthRetryableFetchError' || text.includes('network') || text.includes('failed to fetch') || text.includes('fetch failed')) {
    return msg('인터넷 연결을 확인해 주세요');
  }
  return msg('문제가 생겼어요. 잠시 후 다시 해 주세요');
}
