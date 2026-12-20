// 번역 사전 모음과 번역 함수. 한국어 원문이 곧 열쇠(키)라서, 한국어는 사전 없이 원문 그대로 씀.
import { fill, type Params } from './fill.ts';
import { KO_MESSAGES, type Dict, type Msg } from './messages.ts';
import type { Lang } from './languages.ts';
import { en } from './locales/en.ts';
import { ja } from './locales/ja.ts';
import { zh } from './locales/zh.ts';
import { es } from './locales/es.ts';
import { ru } from './locales/ru.ts';
import { pt } from './locales/pt.ts';
import { hi } from './locales/hi.ts';
import { de } from './locales/de.ts';
import { fr } from './locales/fr.ts';
import { nl } from './locales/nl.ts';
import { it } from './locales/it.ts';
import { id } from './locales/id.ts';
import { th } from './locales/th.ts';

export const DICTS: Record<Exclude<Lang, 'ko'>, Dict> = { en, ja, zh, es, ru, pt, hi, de, fr, nl, it, id, th };

const KNOWN = new Set<string>(KO_MESSAGES);
export const isMsg = (s: string): s is Msg => KNOWN.has(s);

/** 번역: 사전에 없으면 한국어 원문으로 (빈칸은 채움) */
export function translate(lang: Lang, key: Msg, params?: Params): string {
  const text = lang === 'ko' ? key : DICTS[lang][key] || key;
  return fill(text, params);
}

/** 저장된 값(악기·연습 종류 등) 번역: 아는 말이면 번역, 사용자가 직접 적은 글자면 그대로 */
export function translateValue(lang: Lang, value: string): string {
  return isMsg(value) ? translate(lang, value) : value;
}
