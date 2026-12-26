import { useEffect, useState } from 'react';
import { ImageBackground, KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { initialWindowMetrics, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Gaegu_400Regular, Gaegu_700Bold } from '@expo-google-fonts/gaegu';
import { GoalsScreen } from './src/screens/GoalsScreen';
import { TunerScreen } from './src/screens/TunerScreen';
import { MetronomeScreen } from './src/screens/MetronomeScreen';
import { PlayerScreen } from './src/screens/PlayerScreen';
import { FeedScreen } from './src/screens/FeedScreen';
import { TabBar, TabId } from './src/components/TabBar';
import { DEFAULT_METRONOME, MetronomeSettings, parseMetronome } from './src/metronome/metronome';
import { useMetronome } from './src/metronome/useMetronome';
import { loadSetting, saveSetting, TOOL_KEYS } from './src/storage';
import { colors, MAX_CONTENT_WIDTH } from './src/theme';
import { AuthProvider } from './src/auth/AuthProvider';
import { ShareProvider, useShare } from './src/sharing/ShareProvider';
import { AvatarProvider } from './src/avatar/AvatarProvider';
import { SHARING_ENABLED } from './src/features';
import { LibraryProvider } from './src/library/LibraryProvider';
import { RigProvider, useRig } from './src/tone/RigProvider';
import { I18nProvider, useI18n } from './src/i18n/I18nProvider';
import { Onboarding } from './src/components/Onboarding';
import { ONBOARDING_KEY, parseOnboardingSeen } from './src/onboarding';

// 글꼴·설정을 다 읽을 때까지 시작 화면(공책 아이콘)을 띄워 둠 → 빈 화면이 깜빡이지 않게
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  return (
    // 시계·홈 버튼 줄의 실제 높이를 재서 알려 줌 (안드로이드는 앱이 그 밑까지 그려져서 직접 비켜야 함)
    <SafeAreaProvider initialMetrics={initialWindowMetrics}>
      <I18nProvider>
        <Main />
      </I18nProvider>
    </SafeAreaProvider>
  );
}

function Main() {
  const i18n = useI18n();
  const [fontsLoaded, fontError] = useFonts({ Gaegu_400Regular, Gaegu_700Bold });
  const [tab, setTab] = useState<TabId>('goals');
  // 메트로놈은 메트로놈 탭·플레이어 탭이 같이 쓰므로 여기(맨 위)에 둠
  const [metro, setMetro] = useState<MetronomeSettings>(DEFAULT_METRONOME);
  const [metroLoaded, setMetroLoaded] = useState(false);
  const engine = useMetronome(metro);
  // 처음 설치 후 안내: 한 번 보면(건너뛰기 포함) 다시 안 뜸. null = 아직 읽는 중
  const [onboarding, setOnboarding] = useState<boolean | null>(null);
  useEffect(() => {
    loadSetting(ONBOARDING_KEY, parseOnboardingSeen).then((seen) => setOnboarding(!seen));
  }, []);
  const finishOnboarding = () => {
    setOnboarding(false);
    saveSetting(ONBOARDING_KEY, true).catch(() => {});
  };

  useEffect(() => {
    loadSetting(TOOL_KEYS.metronome, parseMetronome).then((m) => { setMetro(m); setMetroLoaded(true); });
  }, []);
  useEffect(() => {
    if (metroLoaded) saveSetting(TOOL_KEYS.metronome, metro).catch(() => {});
  }, [metro, metroLoaded]);

  const ready = (fontsLoaded || !!fontError) && i18n.ready && onboarding !== null;
  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => {});
  }, [ready]);

  if (!ready) return <View style={{ flex: 1, backgroundColor: colors.paper }} />;

  // 탭을 바꿔도 녹음·재생이 끊기지 않도록 네 화면(나눔이 켜지면 다섯)을 모두 띄워 두고, 안 보이는 화면만 숨김
  const screen = (id: TabId) => [s.screen, tab !== id && s.hidden];
  return (
    <AuthProvider>
    {/* 1.1 나눔 상태: 항상 붙어 있지만 나눔 스위치가 꺼져 있으면 아무 일도 안 함 */}
    <ShareProvider>
    <AvatarProvider>
    <LibraryProvider>
    {/* 🎸 Rig 엔진: 창을 닫거나 탭을 바꿔도 소리가 계속 나게 맨 위에 둠 */}
    <RigProvider>
    <ImageBackground source={require('./assets/paper.png')} resizeMode="repeat" style={s.bg} imageStyle={s.paperTile}>
      {/* 위(시계·배터리)와 아래(홈 버튼·손짓 줄)를 비켜서 그림. 화면마다의 여백은 각 화면 안쪽에 줌 */}
      <SafeAreaView style={{ flex: 1 }}>
        <StatusBar style="dark" />
        {/* 넓은 화면(아이패드·맥)에서는 가운데 기둥 안에만 내용을 그림 */}
        {/* 안드로이드는 키보드가 화면을 그냥 덮으므로, 키보드 높이만큼 내용을 줄임 (아래 탭은 키보드 뒤에 둠) */}
        <KeyboardAvoidingView style={s.column} behavior="padding" enabled={Platform.OS === 'android'}>
        <View style={screen('goals')}><GoalsScreen active={tab === 'goals'} onShowOnboarding={() => setOnboarding(true)} /></View>
        <View style={screen('tuner')}><TunerScreen active={tab === 'tuner'} /></View>
        <View style={screen('metronome')}><MetronomeScreen settings={metro} onChange={setMetro} engine={engine} /></View>
        <View style={screen('player')}><PlayerScreen metro={metro} onMetro={setMetro} engine={engine} /></View>
        {SHARING_ENABLED && <View style={screen('feed')}><FeedScreen active={tab === 'feed'} /></View>}
        </KeyboardAvoidingView>
        <Tabs value={tab} onChange={setTab} metronomeOn={engine.running} />
        <Onboarding visible={onboarding} onDone={finishOnboarding} />
      </SafeAreaView>
    </ImageBackground>
    </RigProvider>
    </LibraryProvider>
    </AvatarProvider>
    </ShareProvider>
    </AuthProvider>
  );
}

/** 아래 탭 + 배지. 함께 탭 배지(받은 친구 요청 수)는 나눔 상태에서 꺼내므로 ShareProvider 안에서 그림 */
function Tabs({ value, onChange, metronomeOn }: { value: TabId; onChange: (t: TabId) => void; metronomeOn: boolean }) {
  const { incomingRequests } = useShare(); // 공유가 꺼져 있으면 늘 0
  const { phase } = useRig();
  return (
    <TabBar value={value} onChange={onChange}
      badges={{ goals: phase === 'on' ? '🔊' : undefined, metronome: metronomeOn ? '🔊' : undefined, feed: incomingRequests > 0 ? String(incomingRequests) : undefined }} />
  );
}

const s = StyleSheet.create({
  bg: { flex: 1, backgroundColor: colors.paper },
  // 웹(윈도우 앱)에서 종이 무늬가 왼쪽 위 한 칸에만 깔리던 문제: 화면 전체로 늘려 반복
  paperTile: { width: '100%', height: '100%' },
  column: { flex: 1, width: '100%', maxWidth: MAX_CONTENT_WIDTH, alignSelf: 'center' },
  screen: { flex: 1 },
  hidden: { display: 'none' },
});
