// 처음 설치 후 안내 카드 + "이 앱을 만든 이유" 글 (문장은 한국어 원문 = 번역 키, 화면에서 t()로 번역)
import { msg } from './i18n/fill.ts';
import type { Msg } from './i18n/messages.ts';

/** 안내를 봤는지 저장하는 열쇠. 안내 내용을 크게 바꾸면 v2로 올려서 다시 보여 줌 */
export const ONBOARDING_KEY = 'practice-app/onboarding/v1';

/** 저장된 값 → 이미 봤는지 (깨진 값이면 안 본 것으로) */
export function parseOnboardingSeen(raw: string | null): boolean {
  if (!raw) return false;
  try {
    return JSON.parse(raw) === true;
  } catch {
    return false;
  }
}

export type OnboardingCard = { icon: string; title: Msg; body: Msg };

export const ONBOARDING_CARDS: OnboardingCard[] = [
  {
    icon: '🎵',
    title: msg('Practice and peace에 온 걸 환영해요!'),
    body: msg('오늘 무엇을 연습할지 선언하면, 그 약속이 나를 움직이는 힘이 돼요. 전 세계 연주자들이 함께 응원해요.'),
  },
  {
    icon: '📒',
    title: msg('오늘의 연습 목표 선언'),
    body: msg('교재·앨범·곡·릭 중에서 오늘 연습할 것을 정해요. 메트로놈 카운트인 뒤에 녹음하고, 다 하면 "참 잘했어요" 도장을 받아요.'),
  },
  {
    icon: '🎸',
    title: msg('연습 도구'),
    body: msg('아래 탭에서 튜너·메트로놈·플레이어(구간 반복, 속도 조절)를 쓸 수 있어요. 로그인 없이도 돼요.'),
  },
  {
    icon: '⭐',
    title: msg('듣고, 응원하고, 응원받기'),
    body: msg('다른 연주자의 연습을 듣고 별점으로 응원해요. 공유하려면 👤 로그인이 필요해요. (공유·응원 기능은 곧 열려요!)'),
  },
];

/** 설정 > 이 앱을 만든 이유 (만든 사람의 글, 맞춤법만 다듬음) */
export const PURPOSE: Msg[] = [
  msg('이 앱의 목적은 연주자들이 본인이 어떤 것을 연습할지 다른 유저들에게 선언함으로써 스스로에게 강한 동기를 부여하는 것이며, 타 유저의 연습 목표와 수행 결과를 듣고 격려하고, 격려받기 위해 만들어졌으며, 전 세계 모든 연주자들의 격려가 더 강한 동기를 부여하고 연습 목표를 선언하는 것을 즐겁게 만드는 것이다.'),
  msg('오늘부터 당신은 우리와 함께하며 연습과 진행 과정을 데이터로 쌓아 가며, 전 세계 연주자에게 당신의 시각에서의 격려와 응원을 할 수 있는 자격이 주어지며, 당신은 전 세계 연주자로부터 격려와 응원을 받을 수 있는 자격 또한 주어진다.'),
  msg('우리는 그동안 느껴 보지 못한 성취감을 느끼게 될 것이다.'),
];

/** 개인정보처리방침·이용약관 주소 (GitHub Pages, 저장소의 docs/ 폴더) */
export const LEGAL_URLS = {
  privacy: 'https://kwontobi.github.io/Practice-app/privacy.html',
  terms: 'https://kwontobi.github.io/Practice-app/terms.html',
  support: 'https://kwontobi.github.io/Practice-app/',
} as const;
