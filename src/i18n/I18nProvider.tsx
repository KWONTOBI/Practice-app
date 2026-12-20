// 지금 언어를 앱 전체에 알려 주는 곳. 화면에서는 const { t, tx } = useI18n() 으로 씀.
// - t('한국어 원문', { 빈칸 }) → 지금 언어로 번역
// - tx(저장된 값) → 아는 말(악기·연습 종류 등)이면 번역, 사용자가 적은 글자면 그대로
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { useLocales } from 'expo-localization';
import { loadSetting, saveSetting } from '../storage';
import { translate, translateValue } from './index';
import type { Translate } from './fill';
import { Lang, LangChoice, parseLangChoice, pickLanguage } from './languages';

const KEY = 'practice-app/language/v1';

type I18n = {
  lang: Lang; // 지금 보이는 언어
  choice: LangChoice; // 사용자가 고른 것 ('auto' = 폰 언어)
  deviceLang: Lang; // 폰 언어로 고르면 쓰일 언어
  ready: boolean; // 저장된 선택을 불러왔는지
  setChoice: (c: LangChoice) => void;
  t: Translate;
  tx: (value: string) => string;
};

const Ctx = createContext<I18n | null>(null);

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error('useI18n must be used inside I18nProvider');
  return v;
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const locales = useLocales(); // 폰 설정에서 언어를 바꾸면 자동으로 다시 그려짐
  const deviceLang = pickLanguage(locales.map((l) => l.languageTag ?? l.languageCode));
  const [choice, setChoiceState] = useState<LangChoice>('auto');
  const [ready, setReady] = useState(false);

  useEffect(() => {
    loadSetting(KEY, parseLangChoice).then((c) => { setChoiceState(c); setReady(true); });
  }, []);

  const setChoice = useCallback((c: LangChoice) => {
    setChoiceState(c);
    saveSetting(KEY, c).catch(() => {});
  }, []);

  const lang = choice === 'auto' ? deviceLang : choice;

  // 웹: 화면 읽기 프로그램·브라우저 번역기가 언어를 알 수 있게
  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18n>(() => ({
    lang, choice, deviceLang, ready, setChoice,
    t: (key, params) => translate(lang, key, params),
    tx: (v) => translateValue(lang, v),
  }), [lang, choice, deviceLang, ready, setChoice]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
