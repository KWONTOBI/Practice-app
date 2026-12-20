// 연습 도구 화면 공통 틀: 제목 + 세로 스크롤
import { ReactNode } from 'react';
import { Platform, ScrollView, StyleSheet } from 'react-native';
import { CText } from './crayon';
import { colors } from '../theme';

export function ScreenScroll({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={s.inner} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
      <CText bold style={s.h1} accessibilityRole="header">{title}</CText>
      {!!sub && <CText style={s.sub}>{sub}</CText>}
      {children}
    </ScrollView>
  );
}

export const gap = { marginBottom: 14 };

const s = StyleSheet.create({
  inner: { paddingHorizontal: 16, paddingTop: Platform.select({ ios: 8, android: 40, default: 24 }), paddingBottom: 40 },
  h1: { fontSize: 36, lineHeight: 40, transform: [{ rotate: '-1.5deg' }], marginBottom: 2 },
  sub: { fontSize: 18, color: colors.inkSoft, marginBottom: 14 },
});
