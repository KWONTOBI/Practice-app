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
    body: msg('오늘 무엇을 연습할지 선언하면, 그 약속이 나를 움직이는 힘이 돼요. 전 세계 연주자들과 서로 응원하는 공유 기능은 곧 업데이트될 예정이에요.'),
  },
  {
    icon: '📒',
    title: msg('오늘의 연습 목표 선언'),
    body: msg('교재·앨범·곡·릭 중에서 오늘 연습할 것을 정해요. 메트로놈 카운트인 뒤에 녹음하고, 다 하면 "일일연습 완료!" 도장을 받아요.'),
  },
  {
    icon: '🎸',
    title: msg('연습 도구'),
    body: msg('아래 탭에서 튜너·메트로놈·플레이어(구간 반복, 속도 조절)를 쓸 수 있어요.'),
  },
  {
    icon: '🔥',
    title: msg('연습 기록 모으기'),
    body: msg('⏱ 타이머로 연습 시간을 재고, 도장을 모아 연속 기록을 이어 가요. 같은 곡을 다시 녹음하면 처음 녹음과 지금을 나란히 들어 볼 수 있어요.'),
  },
];

/** 설정 > 이 앱을 만든 이유 (만든 사람의 뜻을 부드럽고 재미있는 말투로 다듬음, 2026-12-21) */
export const PURPOSE: Msg[] = [
  msg('연습하겠다고 마음만 먹고, 악기는 케이스 안에서 꿀잠 자게 둔 적… 다들 한 번쯤 있잖아요? 🎸💤 그래서 이 앱이 태어났어요.'),
  msg('오늘 뭘 연습할지 콕 집어 선언하면, 그 약속이 등을 슬쩍 떠밀어 줘요. 선언하고, 녹음하고, 도장 쾅! 하루하루 쌓인 기록은 거짓말을 안 하거든요.'),
  msg('곧 업데이트될 공유 기능이 열리면, 전 세계 연주자들과 서로의 일일연습을 듣고 좋아요로 응원을 주고받을 수 있어요. 혼자 하는 연습보다 같이 하는 연습이 훨씬 덜 외롭잖아요.'),
  msg('천천히, 꾸준히, 즐겁게. 연습(Practice) 끝에는 평화(peace)가 기다리고 있을 거예요. 🕊️'),
];

/** 개인정보처리방침·이용약관 주소 (GitHub Pages, 저장소의 docs/ 폴더) */
export const LEGAL_URLS = {
  privacy: 'https://kwontobi.github.io/Practice-app/privacy.html',
  terms: 'https://kwontobi.github.io/Practice-app/terms.html',
  support: 'https://kwontobi.github.io/Practice-app/',
} as const;
