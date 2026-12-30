// 🎶 축하 공연: 비밀 도감의 한 묶음을 다 모으면 비둘기 합주단이 짧은 곡(assets/band.mp3, 직접 만든 곡)을 연주함.
// '알에서 태어나는 동물' 묶음은 크레용 동물 10마리가 직접 연주
import { useEffect, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { CButton, CText } from './crayon';
import { PAL_ART } from './Friends';
import { STAMP_ART } from './Stamp';
import { STAGE, type AnimalId } from '../hatch';
import type { HiddenStamp, StampSection } from '../stamps';
import { colors } from '../theme';
import { useAudioPlayer } from '../audio/player';
import { KEEP_ALIVE } from '../audio/session';
import { useI18n } from '../i18n/I18nProvider';

const useNative = Platform.OS !== 'web';
const BEAT = 60_000 / 132; // 곡의 한 박 (밀리초)
const BEATS = 24;
const BACK: HiddenStamp[] = ['piano', 'drums', 'violin'];
const FRONT: HiddenStamp[] = ['bass', 'vocal', 'electric'];
const PAINT = [colors.yellow, colors.pink, colors.sky, colors.green, colors.orange, '#D9C2FF'];
const NOTES = ['🎵', '🎶', '✨', '🎵', '💛', '🎶', '🎉'];

export function Concert({ section, reduceMotion, onClose }: { section: StampSection; reduceMotion: boolean; onClose: () => void }) {
  const { t } = useI18n();
  const { width } = useWindowDimensions();
  const player = useAudioPlayer(require('../../assets/band.mp3'), KEEP_ALIVE);
  const [v] = useState(() => new Animated.Value(0)); // 지금 몇 박째인가
  useEffect(() => {
    player.play();
    if (!reduceMotion) Animated.timing(v, { toValue: BEATS, duration: BEAT * BEATS, easing: Easing.linear, useNativeDriver: useNative }).start();
    return () => v.stopAnimation();
  }, [player, reduceMotion, v]);

  const w = Math.min(width - 24, 460);
  const size = w / 3.5;
  // 박자에 맞춰 폴짝폴짝 (앞줄과 뒷줄이 번갈아)
  const half = Array.from({ length: BEATS * 2 + 1 }, (_, i) => i / 2);
  const bounce = (odd: number) => v.interpolate({ inputRange: half, outputRange: half.map((b) => (b % 1 && Math.floor(b) % 2 === odd ? -12 : 0)) });
  const bird = (kind: HiddenStamp, i: number, odd: number) => (
    <Animated.View key={kind} style={{ transform: [{ translateY: bounce((odd + i) % 2) }] }}>
      <Image source={STAMP_ART[kind]} style={{ width: size, height: size * 0.83, tintColor: PAINT[i + odd * 3] }} resizeMode="contain" accessibilityIgnoresInvertColors />
    </Animated.View>
  );
  // 동물들은 폴짝 뛰면서 몸도 좌우로 까딱까딱. 앞줄일수록 크게
  const sway = (odd: number) => v.interpolate({ inputRange: half, outputRange: half.map((b) => (b % 1 ? '0deg' : (b + odd) % 2 ? '5deg' : '-5deg')) });
  const pal = (id: AnimalId, i: number, row: number) => {
    const px = w / [4.3, 4.15, 3.5][row];
    return (
      <Animated.View key={id} style={{ transform: [{ translateY: bounce((row + i) % 2) }, { rotate: reduceMotion ? '0deg' : sway((row + i) % 2) }] }}>
        <Image source={PAL_ART[id]} style={{ width: px, height: px }} resizeMode="contain" accessibilityIgnoresInvertColors />
      </Animated.View>
    );
  };
  return (
    <View style={s.dim} accessibilityViewIsModal>
      <View style={[s.stage, { width: w }]}>
        <View style={s.curtain}>{Array.from({ length: 12 }, (_, i) => <View key={i} style={[s.fold, i % 2 === 1 && s.foldDark]} />)}</View>
        <CText bold style={s.title} accessibilityRole="header">🎉 {t('{name} 묶음을 모두 모았어요!', { name: t(section.title) })}</CText>
        {section.id === 'egg' ? STAGE.map((ids, row) => <View key={row} style={[s.line, s.palLine]}>{ids.map((id, i) => pal(id, i, row))}</View>) : (
          <>
            <View style={s.line}>{BACK.map((k, i) => bird(k, i, 0))}</View>
            <View style={s.line}>{FRONT.map((k, i) => bird(k, i, 1))}</View>
          </>
        )}
        <View style={s.floor} />
        {!reduceMotion && NOTES.map((e, i) => {
          const at = i * 2.4;
          return (
            <Animated.View key={i} pointerEvents="none" style={[s.note, { left: `${8 + ((i * 37) % 80)}%`, opacity: v.interpolate({ inputRange: [at, at + 0.5, at + 6, at + 8], outputRange: [0, 1, 1, 0], extrapolate: 'clamp' }),
              transform: [{ translateY: v.interpolate({ inputRange: [at, at + 8], outputRange: [0, -size * 2.2], extrapolate: 'clamp' }) }] }]}>
              <CText style={s.emoji}>{e}</CText>
            </Animated.View>
          );
        })}
        <CButton label={t('닫기')} onPress={onClose} color={colors.yellow} style={{ alignSelf: 'center', marginTop: 14 }} />
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  dim: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(30,20,20,0.72)', alignItems: 'center', justifyContent: 'center' },
  stage: { backgroundColor: '#4A3560', borderWidth: 3, borderColor: colors.ink, borderRadius: 20, paddingBottom: 16, overflow: 'hidden' },
  curtain: { flexDirection: 'row', height: 30 },
  fold: { flex: 1, backgroundColor: colors.red, borderBottomLeftRadius: 14, borderBottomRightRadius: 14 },
  foldDark: { backgroundColor: '#C2431D' },
  title: { color: '#fff', fontSize: 22, lineHeight: 27, textAlign: 'center', marginVertical: 12, paddingHorizontal: 12 },
  line: { flexDirection: 'row', justifyContent: 'space-evenly', marginTop: 12 },
  palLine: { marginTop: 4 },
  floor: { height: 14, backgroundColor: '#C98B4B', marginTop: 4 },
  note: { position: 'absolute', bottom: 80 },
  emoji: { fontSize: 28, lineHeight: 36 },
});
