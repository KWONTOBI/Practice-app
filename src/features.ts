// 기능 스위치. 1.0은 "연습 도구 + 혼자 기록"으로 먼저 내고, 공유(로그인·공개 범위·피드)는 1.1에서 켬.
// .env 에 EXPO_PUBLIC_SHARING=on 이 있으면 켜짐 (개발·시험용). 스토어 빌드(EAS)에는 이 값을 넣지 않음.
export const SHARING_ENABLED = process.env.EXPO_PUBLIC_SHARING === 'on';
// 소리 까닭 찾기용 숫자("소리 계산 N% · 끊김 N번"과 영어 한 줄). 배포판과 보통 시험판에는 안 보이고,
// GitHub Actions "안드로이드 앱"을 diag 켜고 만들 때만 보임 (eas.json의 apk-diag)
export const SOUND_DIAG = process.env.EXPO_PUBLIC_SOUND_DIAG === 'on';
