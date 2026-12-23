// 숨은 도장이 나왔을 때의 등장 효과: 괴수는 화면이 쿵쿵, 벌꿀오소리는 후다닥 지나감, 나머지는 그림이 흩날림.
// 처음 찾은 도장이면 위에 알림 띠. 터치는 모두 통과시킴. '움직임 줄이기'를 켰으면 알림 띠만.
import { useCallback, useEffect, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, StyleSheet, useWindowDimensions, View } from 'react-native';
import { CText } from './crayon';
import { STAMP_ART, StampFace } from './Stamp';
import { stampName, type HiddenStamp } from '../stamps';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

const useNative = Platform.OS !== 'web';
const CONFETTI: Record<Exclude<HiddenStamp, 'monster' | 'badger'>, { emoji: string[]; up?: boolean }> = {
  rocker: { emoji: ['🎵', '🎸', '⚡', '🎶'], up: true },
  golden: { emoji: ['✨', '🌟', '✨', '💛'], up: true },
  crown: { emoji: ['👑', '🎉', '🔥', '🎊'] },
  owl: { emoji: ['🌙', '⭐', '💤', '✨'] },
  santa: { emoji: ['❄️', '🎁', '❄️', '🎄'] },
  newyear: { emoji: ['🎉', '🌅', '🎊', '✨'] },
};
const PIECES = 18;
type Piece = { emoji: string; x: number; delay: number; sway: number; size: number };
type Party = { id: number; kind: HiddenStamp; isNew: boolean; pieces: Piece[] };

let nextId = 0;
const makeParty = (kind: HiddenStamp, isNew: boolean): Party => ({
  id: ++nextId, kind, isNew,
  pieces: kind === 'monster' || kind === 'badger' ? [] : Array.from({ length: PIECES }, (_, i) => ({
    emoji: CONFETTI[kind].emoji[i % CONFETTI[kind].emoji.length],
    x: ((i + Math.random()) / PIECES) * 0.94, delay: Math.random() * 0.4, sway: (Math.random() - 0.5) * 80, size: 22 + Math.random() * 16,
  })),
});

export function useStampParty(reduceMotion: boolean) {
  const [party, setParty] = useState<Party | null>(null);
  const [shake] = useState(() => new Animated.Value(0));
  const celebrate = (kind: HiddenStamp, isNew: boolean) => {
    if (reduceMotion && !isNew) return;
    setParty(makeParty(kind, isNew));
    if (kind !== 'monster' || reduceMotion) return;
    // 쿵, 쿵, 쿵 (점점 작게)
    const step = (toValue: number, duration: number) => Animated.timing(shake, { toValue, duration, useNativeDriver: useNative });
    shake.setValue(0);
    Animated.sequence([12, 9, 6].flatMap((d) => [step(d, 70), step(-d * 0.6, 90), step(0, 90), Animated.delay(130)])).start();
  };
  const done = useCallback((id: number) => setParty((p) => (p?.id === id ? null : p)), []);
  return {
    celebrate,
    shakeStyle: { transform: [{ translateY: shake }] },
    partyView: party && <PartyView key={party.id} party={party} still={reduceMotion} onDone={done} />,
  };
}

function PartyView({ party, still, onDone }: { party: Party; still: boolean; onDone: (id: number) => void }) {
  const { t } = useI18n();
  const { width, height } = useWindowDimensions();
  const [v] = useState(() => new Animated.Value(0));
  const { id, kind, isNew, pieces } = party;
  const name = t(stampName(kind));
  const news = isNew ? `${t('새 도장을 찾았어요!')} ${name}` : null;

  useEffect(() => {
    const ms = kind === 'badger' ? 1900 : 2800;
    if (!still) Animated.timing(v, { toValue: 1, duration: ms, easing: Easing.linear, useNativeDriver: useNative }).start();
    if (news) AccessibilityInfo.announceForAccessibility(news);
    const timer = setTimeout(() => onDone(id), news ? 4500 : ms);
    return () => { clearTimeout(timer); v.stopAnimation(); };
  }, [id, kind, news, still, v, onDone]);

  const up = kind !== 'monster' && kind !== 'badger' && CONFETTI[kind].up;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, s.clip]}>
      {!still && kind === 'badger' && (
        <Animated.View style={[s.runner, { transform: [
          { translateX: v.interpolate({ inputRange: [0, 1], outputRange: [width + 20, -260] }) },
          // 폴짝폴짝 뛰는 모습
          { translateY: v.interpolate({ inputRange: Array.from({ length: 17 }, (_, i) => i / 16), outputRange: Array.from({ length: 17 }, (_, i) => (i % 2 ? -16 : 0)) }) },
        ] }]}>
          <Animated.Image source={STAMP_ART.badger} style={s.badger} resizeMode="contain" />
          <CText style={s.dust}>💨</CText>
        </Animated.View>
      )}
      {!still && pieces.map((p, i) => {
        const at = [0, p.delay, p.delay + 0.6, 1];
        const far = height + 60;
        return (
          <Animated.View key={i} style={[s.piece, { left: p.x * width, opacity: v.interpolate({ inputRange: [0, 0.8, 1], outputRange: [1, 1, 0] }), transform: [
            { translateY: v.interpolate({ inputRange: at, outputRange: up ? [far, far, -60, -60] : [-60, -60, far, far] }) },
            { translateX: v.interpolate({ inputRange: [0, 0.35, 0.7, 1], outputRange: [0, p.sway, -p.sway, 0] }) },
          ] }]}>
            <CText style={{ fontSize: p.size, lineHeight: p.size * 1.3 }}>{p.emoji}</CText>
          </Animated.View>
        );
      })}
      {news && (
        <View style={s.banner}>
          <StampFace kind={kind} />
          <View style={{ flexShrink: 1 }}>
            <CText bold style={s.title}>{t('새 도장을 찾았어요!')}</CText>
            <CText bold style={s.name}>{name}</CText>
            <CText style={s.where}>{t('📅 연습 기록의 비밀 도장 도감에 담았어요')}</CText>
          </View>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  clip: { overflow: 'hidden' },
  runner: { position: 'absolute', left: 0, bottom: 24, flexDirection: 'row', alignItems: 'center' },
  badger: { width: 170, height: 142, tintColor: colors.ink },
  dust: { fontSize: 44, lineHeight: 56 },
  piece: { position: 'absolute', top: 0, left: 0 },
  banner: { position: 'absolute', top: 12, alignSelf: 'center', maxWidth: '94%', flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12,
    backgroundColor: colors.card, borderWidth: 2.5, borderColor: colors.ink, borderRadius: 20 },
  title: { fontSize: 17, color: colors.inkSoft },
  name: { fontSize: 24, lineHeight: 28 },
  where: { fontSize: 15, color: colors.inkSoft },
});
