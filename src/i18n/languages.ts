// 앱이 지원하는 언어 목록과 "폰 언어 → 앱 언어" 고르기. (화면·저장과 상관없는 순수 계산이라 테스트하기 쉬움)

export const LANGUAGES = [
  { code: 'ko', name: '한국어' },
  { code: 'en', name: 'English' },
  { code: 'ja', name: '日本語' },
  { code: 'zh', name: '简体中文' },
  { code: 'es', name: 'Español' },
  { code: 'ru', name: 'Русский' },
  { code: 'pt', name: 'Português' },
  { code: 'hi', name: 'हिन्दी' },
  { code: 'de', name: 'Deutsch' },
  { code: 'fr', name: 'Français' },
  { code: 'nl', name: 'Nederlands' },
  { code: 'it', name: 'Italiano' },
  { code: 'id', name: 'Bahasa Indonesia' },
  { code: 'th', name: 'ไทย' },
] as const;

export type Lang = (typeof LANGUAGES)[number]['code'];
/** 'auto' = 폰 언어 따라가기 */
export type LangChoice = Lang | 'auto';

/** 대표 언어. 폰 언어를 지원하지 않으면 이걸로 */
export const DEFAULT_LANG: Lang = 'ko';

const CODES = new Set<string>(LANGUAGES.map((l) => l.code));
export const isLang = (v: unknown): v is Lang => typeof v === 'string' && CODES.has(v);

/** 'pt-BR', 'zh_Hant_TW', 'in'(옛 안드로이드의 인도네시아어) 같은 값 → 앱 언어. 모르면 null */
export function toLang(code: string | null | undefined): Lang | null {
  if (!code) return null;
  const base = code.trim().toLowerCase().split(/[-_]/)[0];
  if (base === 'in') return 'id';
  return isLang(base) ? base : null;
}

/** 폰에 설정된 언어들(선호 순서) 중 앱이 지원하는 첫 번째. 없으면 한국어 */
export function pickLanguage(deviceCodes: readonly (string | null | undefined)[]): Lang {
  for (const c of deviceCodes) {
    const l = toLang(c);
    if (l) return l;
  }
  return DEFAULT_LANG;
}

/** 저장된 언어 선택 읽기 (깨졌으면 'auto') */
export function parseLangChoice(raw: string | null): LangChoice {
  if (!raw) return 'auto';
  try {
    const v: unknown = JSON.parse(raw);
    return v === 'auto' || isLang(v) ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export const languageName = (l: Lang) => LANGUAGES.find((x) => x.code === l)?.name ?? l;
