// 기능 스위치. 1.0은 "연습 도구 + 혼자 기록"으로 먼저 내고, 공유(로그인·공개 범위·피드)는 1.1에서 켬.
// .env 에 EXPO_PUBLIC_SHARING=on 이 있으면 켜짐 (개발·시험용). 스토어 빌드(EAS)에는 이 값을 넣지 않음.
export const SHARING_ENABLED = process.env.EXPO_PUBLIC_SHARING === 'on';
