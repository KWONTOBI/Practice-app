// 연습 도구 화면 공통 틀: 제목 + 세로 스크롤
import { ReactNode } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { CText } from './crayon';
import { LockScrollView } from './ScrollLock';
import { colors } from '../theme';

export function ScreenScroll({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <LockScrollView style={{ flex: 1 }} contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <CText bold style={s.h1} accessibilityRole="header">{title}</CText>
      {!!sub && <CText style={s.sub}>{sub}</CText>}
      {children}
    </LockScrollView>
  );
}

export const gap = { marginBottom: 14 };

const s = StyleSheet.create({
  inner: { paddingHorizontal: 16, paddingTop: Platform.select({ web: 24, default: 8 }), paddingBottom: 40 },
  // alignSelf: 글자 길이만큼만 기울여야 넓은 화면에서 아래 줄과 겹치지 않음
  h1: { fontSize: 36, lineHeight: 40, transform: [{ rotate: '-1.5deg' }], marginBottom: 2, alignSelf: 'flex-start' },
  sub: { fontSize: 18, color: colors.inkSoft, marginBottom: 14 },
});
