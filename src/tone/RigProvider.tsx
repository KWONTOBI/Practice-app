// 🎸 Rig 상태: 설정 + 켜져 있는 엔진(rigHost)을 앱 맨 위에서 갖고 있음 → Rig 창을 닫아도, 다른 탭에서도 소리가 계속 남.
// - '소리 켜기'를 해 두면 앱을 다시 열었을 때도 저절로 켜짐
// - 앱이 뒤로 가면 잠깐 멈추고, 돌아오면 다시 남 (폰·태블릿)
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { canAutoStart, NAM_SUPPORTED, startLive, TONE_SUPPORTED } from './live';
import { createRigHost, type HostState, type RigHost, type StartResult } from './rigHost';
import { DEFAULT_RIG, dropMissing, parseRig, RIG_KEY, type RigSettings } from './rig';
import { claimForRig } from '../audio/session';
import { useLibrary } from '../library/LibraryProvider';
import { findItem, type LibItem, type Library } from '../library/library';
import { loadSetting, saveSetting } from '../storage';

const WEB = Platform.OS === 'web';

/** 지금 보관함에서 파일 주소 찾기 (보관함이 바뀔 때마다 source를 새로 넣음) */
function makeHost() {
  let source: { lib: Library; uriOf: (i: LibItem) => Promise<string> } | null = null;
  const host = createRigHost({
    start: startLive,
    uri: async (id) => {
      const it = source && findItem(source.lib, id);
      return it ? source?.uriOf(it) : undefined;
    },
    nam: NAM_SUPPORTED,
    claim: claimForRig,
  });
  return { host, setSource: (s: NonNullable<typeof source>) => { source = s; } };
}

type Ctx = HostState & {
  rig: RigSettings;
  setRig: (next: RigSettings) => void;
  turnOn: () => Promise<StartResult>;
  turnOff: () => void;
  host: RigHost;
};
const RigContext = createContext<Ctx | null>(null);

export function RigProvider({ children }: { children: ReactNode }) {
  const { lib, uriOf, ready } = useLibrary();
  const [{ host, setSource }] = useState(makeHost);
  const state = useSyncExternalStore(host.subscribe, host.getState, host.getState);
  const [saved, setRig] = useState<RigSettings>(DEFAULT_RIG);
  const [loaded, setLoaded] = useState(false);
  // 보관함에서 지운 NAM·IR은 Rig에서도 빼고 씀
  const rig = useMemo(() => (ready ? dropMissing(saved, (id) => !!findItem(lib, id)) : saved), [saved, ready, lib]);

  useEffect(() => {
    loadSetting(RIG_KEY, parseRig).then((r) => { setRig(r); setLoaded(true); });
  }, []);
  useEffect(() => { setSource({ lib, uriOf }); }, [setSource, lib, uriOf]);
  useEffect(() => {
    if (!loaded || !ready) return;
    saveSetting(RIG_KEY, rig).catch(() => {});
    host.set(rig);
  }, [host, rig, loaded, ready]);

  // 앱을 켰을 때: 지난번에 켜 뒀으면 저절로 켬 (마이크 권한을 이미 받았을 때만)
  const auto = loaded && ready && rig.live && TONE_SUPPORTED;
  const [tried, setTried] = useState(false);
  useEffect(() => {
    if (!loaded || !ready || tried) return;
    const go = () => {
      setTried(true);
      if (auto) canAutoStart().then((ok) => (ok ? host.turnOn() : null)).catch(() => {});
    };
    if (!WEB || !auto) {
      const id = setTimeout(go, 0);
      return () => clearTimeout(id);
    }
    // 브라우저는 사용자가 화면을 한 번 눌러야 소리를 낼 수 있음
    window.addEventListener('pointerup', go, { once: true });
    window.addEventListener('keyup', go, { once: true });
    return () => {
      window.removeEventListener('pointerup', go);
      window.removeEventListener('keyup', go);
    };
  }, [host, auto, loaded, ready, tried]);

  // 앱이 뒤로 가면 멈춤 (녹음 중이면 그대로 둠), 돌아오면 다시. 웹·윈도우는 창이 뒤에 있어도 계속 남
  useEffect(() => {
    if (WEB) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background' && !host.taking()) host.hold('background');
      if (st === 'active') host.release('background');
    });
    return () => sub.remove();
  }, [host]);
  useEffect(() => () => { host.turnOff(); }, [host]);

  const turnOn = useCallback(async () => {
    const r = await host.turnOn();
    if (r === 'ok') setRig((p) => ({ ...p, live: true }));
    return r;
  }, [host]);
  const turnOff = useCallback(() => {
    setRig((p) => ({ ...p, live: false }));
    host.turnOff();
  }, [host]);

  const value = useMemo(() => ({ ...state, rig, setRig, turnOn, turnOff, host }), [state, rig, turnOn, turnOff, host]);
  return <RigContext.Provider value={value}>{children}</RigContext.Provider>;
}

export function useRig(): Ctx {
  const c = useContext(RigContext);
  if (!c) throw new Error('RigProvider is missing');
  return c;
}
