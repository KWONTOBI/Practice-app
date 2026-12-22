import { useEffect, useState } from 'react';
import { ImageBackground, SafeAreaView, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { useFonts, Gaegu_400Regular, Gaegu_700Bold } from '@expo-google-fonts/gaegu';
import { GoalsScreen } from './src/screens/GoalsScreen';
import { TunerScreen } from './src/screens/TunerScreen';
import { MetronomeScreen } from './src/screens/MetronomeScreen';
import { PlayerScreen } from './src/screens/PlayerScreen';
import { TabBar, TabId } from './src/components/TabBar';
import { DEFAULT_METRONOME, MetronomeSettings, parseMetronome } from './src/metronome/metronome';
import { useMetronome } from './src/metronome/useMetronome';
import { loadSetting, saveSetting, TOOL_KEYS } from './src/storage';
import { colors, MAX_CONTENT_WIDTH } from './src/theme';
import { AuthProvider } from './src/auth/AuthProvider';
import { LibraryProvider } from './src/library/LibraryProvider';
import { I18nProvider, useI18n } from './src/i18n/I18nProvider';
import { Onboarding } from './src/components/Onboarding';
import { ONBOARDING_KEY, parseOnboardingSeen } from './src/onboarding';

// 글꼴·설정을 다 읽을 때까지 시작 화면(공책 아이콘)을 띄워 둠 → 빈 화면이 깜빡이지 않게
SplashScreen.preventAutoHideAsync().catch(() => {});

export default function App() {
  return (
    <I18nProvider>
      <Main />
    </I18nProvider>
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

  // 탭을 바꿔도 녹음·재생이 끊기지 않도록 네 화면을 모두 띄워 두고, 안 보이는 화면만 숨김
  const screen = (id: TabId) => [s.screen, tab !== id && s.hidden];
  return (
    <AuthProvider>
    <LibraryProvider>
    <ImageBackground source={require('./assets/paper.png')} resizeMode="repeat" style={s.bg} imageStyle={s.paperTile}>
      {/* SafeAreaView는 여백(padding)을 자기 값으로 덮어써서, 여백은 각 화면 안쪽에 줌 */}
      <SafeAreaView style={{ flex: 1 }}>
        <StatusBar style="dark" />
        {/* 넓은 화면(아이패드·맥)에서는 가운데 기둥 안에만 내용을 그림 */}
        <View style={s.column}>
        <View style={screen('goals')}><GoalsScreen active={tab === 'goals'} onShowOnboarding={() => setOnboarding(true)} /></View>
        <View style={screen('tuner')}><TunerScreen active={tab === 'tuner'} /></View>
        <View style={screen('metronome')}><MetronomeScreen settings={metro} onChange={setMetro} engine={engine} /></View>
        <View style={screen('player')}><PlayerScreen metro={metro} onMetro={setMetro} engine={engine} /></View>
        </View>
        <TabBar value={tab} onChange={setTab} badges={{ metronome: engine.running ? '🔊' : undefined }} />
        <Onboarding visible={onboarding} onDone={finishOnboarding} />
      </SafeAreaView>
    </ImageBackground>
    </LibraryProvider>
    </AuthProvider>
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
