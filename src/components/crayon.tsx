// 크레용 느낌 기본 부품: 글씨(CText), 상자(CrayonBox), 버튼(CButton), 칩(Chips), 입력칸(CInput)
import { ReactNode } from 'react';
import {
  GestureResponderEvent, Platform, Pressable, ScrollView, StyleProp, StyleSheet, Text, TextInput, TextInputProps, TextProps, TextStyle, useWindowDimensions, View, ViewStyle,
} from 'react-native';
import { colors, crayonPalette, fonts, wobbly } from '../theme';

const WEB = Platform.OS === 'web';

/** -10 -1 [숫자] +1 +10이 한 줄에 안 들어가는 좁은 화면인지 (폰 설정에서 글씨를 키우면 단추도 커지므로 같이 셈). 좁으면 양옆 단추를 위아래로 쌓음 */
export function useNarrow(): boolean {
  const { width, fontScale } = useWindowDimensions();
  return width / Math.max(1, fontScale || 1) < 400;
}

// 개구 글씨체는 같은 크기에서 작아 보여서 기본 크기를 조금 키움
export function CText({ bold, style, ...rest }: TextProps & { bold?: boolean }) {
  return <Text {...rest} style={[{ fontFamily: bold ? fonts.bold : fonts.regular, fontSize: 18, color: colors.ink }, style]} />;
}

// 크레용으로 그린 상자: 굵은 테두리 + 뒤에 살짝 비껴 칠한 색(스티커 느낌)
export function CrayonBox({ children, color = colors.card, shadow = colors.ink, shape = 0, style, innerStyle, tilt = 0 }: {
  children: ReactNode; color?: string; shadow?: string; shape?: number; style?: StyleProp<ViewStyle>;
  innerStyle?: StyleProp<ViewStyle>; tilt?: number;
}) {
  return (
    <View style={[{ transform: [{ rotate: `${tilt}deg` }] }, style]}>
      <View style={[StyleSheet.absoluteFill, wobbly(shape), { backgroundColor: shadow, top: 4, left: 3, right: -3, bottom: -4 }]} />
      <View style={[wobbly(shape), { backgroundColor: color, borderWidth: 2.5, borderColor: colors.ink, padding: 14 }, innerStyle]}>
        {children}
      </View>
    </View>
  );
}

export function CButton({ label, onPress, onPressIn, color = colors.orange, textColor = colors.ink, disabled, small, accessibilityLabel, style, shape = 1, icon }: {
  icon?: ReactNode; // 글자 앞에 놓을 그림 (프로필 사진처럼 글자로 못 쓰는 것)
  label: string; onPress?: () => void; onPressIn?: (e: GestureResponderEvent) => void; color?: string; textColor?: string; disabled?: boolean; small?: boolean;
  accessibilityLabel?: string; style?: StyleProp<ViewStyle>; shape?: number;
}) {
  return (
    // 웹은 onPress가 없으면 아주 짧은 톡(0.05초 미만)의 onPressIn을 무시해서, 빈 onPress라도 넣어 줌
    <Pressable onPress={onPress ?? (() => {})} onPressIn={onPressIn} disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [
        s.btn, wobbly(shape), { backgroundColor: color, opacity: disabled ? 0.4 : 1 },
        small && s.btnSmall, !!icon && s.btnIcon, pressed && s.pressed, style,
      ]}>
      {icon}
      <CText bold style={[{ color: textColor, fontSize: small ? 17 : 20, textAlign: 'center' }, !!icon && s.btnIconText]}>{label}</CText>
    </Pressable>
  );
}

/**
 * 고르기 칩. items는 저장되는 값, show는 화면에 보일 글자 (번역 등). 없으면 값 그대로.
 * 보통은 옆으로 미는 한 줄. wrap: 여러 줄로 감아서 전부 보여 줌 (안 보이는 칩이 있으면 안 되는 곳)
 */
export function Chips({ items, value, onChange, label, show, icon, wrap }: {
  items: readonly string[]; value: string; onChange: (v: string) => void; label?: string; show?: (v: string) => string; icon?: (v: string) => ReactNode; wrap?: boolean;
}) {
  const chips = items.map((it, i) => {
    const on = value === it;
    return (
      <Pressable key={it} onPress={() => onChange(it)} accessibilityRole="radio" accessibilityState={{ selected: on }}
        aria-checked={WEB ? on : undefined} // 웹은 이 값만 읽힘
        style={({ pressed }) => [s.chip, wrap && s.chipWrap, !!icon?.(it) && s.chipIcon, wobbly(i), on && { backgroundColor: crayonPalette[i % crayonPalette.length] },
          on && s.chipOn, pressed && s.pressed]}>
        {icon?.(it)}
        <CText bold={on} style={[{ fontSize: 18 }, s.shrink]}>{show ? show(it) : it}</CText>
      </Pressable>
    );
  });
  if (wrap) return <View style={s.chipWrapRow} accessibilityLabel={label}>{chips}</View>;
  return (
    // flexGrow 0: 남는 세로 공간을 차지해 칩이 길쭉해지지 않게 / alignItems center: 칩 높이를 글자에 맞춤
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.chipRow} contentContainerStyle={s.chipRowInner}
      accessibilityLabel={label}>
      {chips}
    </ScrollView>
  );
}

/** id와 보이는 글자가 다른 선택 칩 (예: id 'bass4' → '4현 베이스') */
export function OptionChips<T extends string | number>({ options, value, onChange, label, wrap }: {
  options: readonly { id: T; label: string; icon?: ReactNode }[]; value: T; onChange: (v: T) => void; label?: string; wrap?: boolean;
}) {
  const find = (key: string) => options.find((o) => String(o.id) === key);
  return (
    <Chips items={options.map((o) => String(o.id))} value={String(value)} label={label} wrap={wrap} show={(key) => find(key)?.label ?? key} icon={(key) => find(key)?.icon}
      onChange={(key) => { const o = find(key); if (o) onChange(o.id); }} />
  );
}

export function CInput({ style, ...rest }: TextInputProps & { style?: StyleProp<TextStyle> }) {
  // 안내 글씨(placeholder)는 흐리게 → 직접 쓴 글씨와 헷갈리지 않게
  return <TextInput placeholderTextColor={colors.hint} {...rest} style={[s.input, wobbly(2), style]} />;
}

/** section: 새 칸이 시작되는 제목 (위를 조금 띄움). icon: 글자 앞에 놓을 그림 */
export function Label({ children, section, icon }: { children: ReactNode; section?: boolean; icon?: ReactNode }) {
  if (!icon) return <CText bold style={[s.label, section && s.labelSection]}>{children}</CText>;
  return <View style={[s.labelRow, section && s.labelSection]}>{icon}<CText bold style={[s.label, s.shrink]}>{children}</CText></View>;
}

const s = StyleSheet.create({
  btn: { borderWidth: 2.5, borderColor: colors.ink, paddingHorizontal: 16, paddingVertical: 8, minHeight: 44,
    alignItems: 'center', justifyContent: 'center', maxWidth: '100%' }, // 긴 글자는 잘리지 않고 버튼 안에서 줄바꿈
  btnSmall: { paddingHorizontal: 11, paddingVertical: 5, minHeight: 38 },
  btnIcon: { flexDirection: 'row', gap: 5 },
  btnIconText: { flexShrink: 1 },
  shrink: { flexShrink: 1 },
  pressed: { transform: [{ scale: 0.95 }, { rotate: '-2deg' }] },
  chipRow: { flexGrow: 0, marginBottom: 8 },
  chipRowInner: { alignItems: 'center', paddingVertical: 3, paddingRight: 8 },
  chipWrapRow: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 8, paddingVertical: 3, marginBottom: 8 },
  chipWrap: { maxWidth: '100%', minHeight: 44 },
  chip: { paddingHorizontal: 14, paddingVertical: 4, marginRight: 7, minHeight: 40, justifyContent: 'center',
    borderWidth: 2, borderColor: colors.inkSoft, borderStyle: 'dashed', backgroundColor: colors.card },
  chipIcon: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  chipOn: { borderStyle: 'solid', borderColor: colors.ink, borderWidth: 2.5, transform: [{ rotate: '-2deg' }] },
  input: { borderWidth: 2, borderColor: colors.ink, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#fff',
    marginBottom: 8, fontFamily: fonts.regular, fontSize: 18, color: colors.ink, minHeight: 44 },
  label: { fontSize: 17, color: colors.inkSoft, marginBottom: 2 },
  labelSection: { marginTop: 14 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
