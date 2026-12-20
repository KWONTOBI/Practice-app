// 번역 문장의 빈칸 채우기: '{n}초 뒤로' + { n: 5 } → '5초 뒤로'
import type { Msg } from './messages.ts';

export type Params = Record<string, string | number>;
/** 번역 함수 모양. 화면에서는 useI18n().t, 테스트·계산 코드에서는 한국어 그대로인 koT */
export type Translate = (key: Msg, params?: Params) => string;

export function fill(text: string, params?: Params): string {
  if (!params) return text;
  return text.replace(/\{(\w+)\}/g, (all, name: string) => (name in params ? String(params[name]) : all));
}

/** 한국어(원문) 번역 함수: 원문이 곧 한국어라 빈칸만 채움 */
export const koT: Translate = (key, params) => fill(key, params);

/** 계산 코드에서 "이 글자는 번역 대상"이라고 표시 (하는 일은 없음, 타입 검사용) */
export const msg = <K extends Msg>(key: K): K => key;

/** 문장 속 빈칸 이름들 (번역 검사용): '{a}와 {b}' → ['a', 'b'] */
export const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
