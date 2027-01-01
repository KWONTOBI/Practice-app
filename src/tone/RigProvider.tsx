// 🎸 Rig 상태: 설정 + 켜져 있는 엔진(rigHost)을 앱 맨 위에서 갖고 있음 → Rig 창을 닫아도, 다른 탭에서도 소리가 계속 남.
// - '소리 켜기'를 해 두면 앱을 다시 열었을 때도 저절로 켜짐
// - 🎚 내 톤: 지금 소리를 이름 붙여 저장하고 한 번에 바꾸기 (tones.ts)
// - 다른 앱을 보는 동안에도 계속 남 (아이폰: app.json의 UIBackgroundModes audio, 안드로이드: RigService 알림)
import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { AU_SUPPORTED, auTone, canAutoStart, dropAuTone, NAM_SUPPORTED, setUsbDirect, startLive, TONE_SUPPORTED, usbDirect } from './live';
import { createRigHost, type HostState, type RigHost, type StartResult } from './rigHost';
import { DEFAULT_RIG, dropMissing, parseRig, RIG_KEY, shouldAskUsb, type RigSettings } from './rig';
import {
  applyTone, beforeId, cleanToneName, makeTone, MAX_TONES, mergeTones, NO_TONES, parseTones, putTone, renameTone, sameTone, TONES_KEY, type Tone, type Tones,
} from './tones';
import { claimForRig } from '../audio/session';
import { useDialog } from '../dialog';
import { useLibrary } from '../library/LibraryProvider';
import { findItem, newId, type LibItem, type Library } from '../library/library';
import { loadSetting, saveSetting } from '../storage';
import { useI18n } from '../i18n/I18nProvider';

const WEB = Platform.OS === 'web';

/** 지금 보관함에서 파일 주소 찾기 (보관함이 바뀔 때마다 source를 새로 넣음). notice = 안드로이드 알림에 쓸 말 */
function makeHost() {
  let source: { lib: Library; uriOf: (i: LibItem) => Promise<string> } | null = null;
  let notice = '';
  const host = createRigHost({
    start: (rig, files, monitor, h) => startLive(rig, files, monitor, h, notice),
    uri: async (id) => {
      const it = source && findItem(source.lib, id);
      return it ? source?.uriOf(it) : undefined;
    },
    nam: NAM_SUPPORTED,
    claim: claimForRig,
  });
  return {
    host,
    setSource: (s: NonNullable<typeof source>) => { source = s; },
    setNotice: (s: string) => { notice = s; },
  };
}

type Ctx = HostState & {
  rig: RigSettings;
  setRig: (next: RigSettings) => void;
  turnOn: () => Promise<StartResult>;
  turnOff: () => void;
  host: RigHost;
  tones: Tones;
  tone: ToneActions;
};
export type ToneActions = {
  /** 톤으로 바꾸기. byHand = 직접 고름 → 녹음도 Rig 소리로. 녹음 중이거나 없는 톤이면 false */
  pick: (id: string, byHand?: boolean) => boolean;
  /** 목표에 연결한 톤 켜기: 이 톤으로 바꾸고 소리도 켬. 못 켜면 조용히 넘어감 (연습·녹음은 그대로 할 수 있게) */
  wake: (id: string) => void;
  /** 지금 소리를 새 톤으로 저장 (이름이 비었거나 꽉 찼으면 false) */
  save: (name: string) => boolean;
  /** 지금 소리로 덮어쓰기 */
  overwrite: (id: string) => void;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  /** 백업의 톤 더하기 */
  merge: (more: readonly Tone[]) => void;
};
const RigContext = createContext<Ctx | null>(null);

export function RigProvider({ children }: { children: ReactNode }) {
  const { lib, uriOf, ready } = useLibrary();
  const { t } = useI18n();
  const [{ host, setSource, setNotice }] = useState(makeHost);
  const state = useSyncExternalStore(host.subscribe, host.getState, host.getState);
  const [saved, setRig] = useState<RigSettings>(DEFAULT_RIG);
  const [tones, setTones] = useState<Tones>(NO_TONES);
  const [loaded, setLoaded] = useState(false);
  // 보관함에서 지운 NAM·IR은 Rig에서도 빼고 씀
  const rig = useMemo(() => (ready ? dropMissing(saved, (id) => !!findItem(lib, id)) : saved), [saved, ready, lib]);

  useEffect(() => {
    Promise.all([loadSetting(RIG_KEY, parseRig), loadSetting(TONES_KEY, parseTones)]).then(([r, list]) => { setRig(r); setTones(list); setLoaded(true); });
  }, []);
  useEffect(() => {
    if (loaded) saveSetting(TONES_KEY, tones).catch(() => {});
  }, [tones, loaded]);
  useEffect(() => { setSource({ lib, uriOf }); }, [setSource, lib, uriOf]);
  useEffect(() => { setNotice(t('마이크를 쓰는 중이에요. 누르면 앱으로 돌아가요.')); }, [setNotice, t]);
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

  // 다른 앱을 보러 가고 돌아온 것을 알려 줌. 웹·윈도우는 창이 뒤에 있어도 늘 그대로라 필요 없음
  useEffect(() => {
    if (WEB) return;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'background') host.setAway(true);
      if (st === 'active') host.setAway(false);
    });
    return () => sub.remove();
  }, [host]);
  useEffect(() => () => { host.turnOff(); }, [host]);

  // 🔌 안드로이드: Rig를 켜 둔 채 오디오 인터페이스가 꽂혀 있으면, 직접 연결을 쓸지 처음 한 번만 물어봄 (답은 폰에 저장. 나중에 Rig 창에서 바꿈)
  // 연결을 바꾸면 소리가 몇 초 끊기므로 녹음하는 동안에는 미룸. 답을 저장하지 못했으면 다음에 앱을 켤 때 다시 물어봄
  const { showDialog } = useDialog(); // 안드로이드에서만 뜨므로(시스템 알림창) 웹용 창은 그리지 않음
  const asked = useRef(false);
  const onUsb = state.phase === 'on' && state.route?.input.type === 'usb';
  useEffect(() => {
    if (!onUsb || asked.current || !shouldAskUsb(usbDirect())) return;
    const answer = (on: boolean) => { setUsbDirect(on).catch(() => {}); };
    const look = () => {
      if (host.taking() || AppState.currentState !== 'active' || !shouldAskUsb(usbDirect())) return;
      clearInterval(timer);
      asked.current = true;
      showDialog(`🔌 ${t('오디오 인터페이스를 찾았어요')}`, [
        t('직접 연결을 쓸까요? 내 소리가 덜 늦게 들려요.'),
        t('대신 켜 둔 동안 유튜브 같은 다른 앱 소리는 인터페이스로 안 나와요. 끈 뒤에도 폰을 껐다 켜야 다시 나오는 폰이 있어요.'),
        t('누르기 전에 인터페이스의 볼륨을 줄여 주세요. 나중에 Rig 창에서 바꿀 수 있어요.'),
      ].join('\n\n'), [
        { text: t('지금처럼 쓰기'), style: 'cancel', onPress: () => answer(false) },
        { text: t('직접 연결 쓰기'), onPress: () => answer(true) },
      ]);
    };
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [onUsb, host, showDialog, t]);

  const turnOn = useCallback(async () => {
    const r = await host.turnOn();
    if (r === 'ok') setRig((p) => ({ ...p, live: true }));
    return r;
  }, [host]);
  const turnOff = useCallback(() => {
    setRig((p) => ({ ...p, live: false }));
    host.turnOff();
  }, [host]);

  // ---------- 🎚 내 톤. 버튼을 누른 순간의 최신 값을 씀 (확인 창을 띄워 둔 사이에 바뀔 수 있음)
  const latest = useRef({ rig, tones, lib, ready });
  useEffect(() => { latest.current = { rig, tones, lib, ready }; });
  const actions = useMemo((): ToneActions => {
    const putRig = (next: RigSettings) => { latest.current = { ...latest.current, rig: next }; setRig(next); };
    const putTones = (next: Tones) => { latest.current = { ...latest.current, tones: next }; setTones(next); };
    const putList = (list: Tone[]) => putTones({ ...latest.current.tones, list });
    // 외부 이펙트의 노브 설정은 아이폰 쪽에 톤마다 따로 기억
    const keepKnobs = (toneId: string) => {
      const { id } = latest.current.rig.au;
      host.inLine(() => (id ? auTone('keep', id, toneId) : dropAuTone(toneId))).catch(() => {});
    };
    const pick = (id: string, byHand?: boolean) => {
      const { rig, tones, lib, ready } = latest.current;
      const back = tones.before?.id === id ? tones.before : null;
      const target = back ?? tones.list.find((x) => x.id === id);
      if (!target || !ready || host.taking()) return false;
      const next = { ...applyTone(rig, target, lib, AU_SUPPORTED), ...(back ? { toneId: back.from } : {}), ...(byHand ? { on: true } : {}) };
      // 지금 소리를 기억해 둠 (저장하지 않고 만지던 소리를 잃지 않게). 바뀌는 것이 없으면 전에 기억한 것을 그대로
      if (rig.toneId !== next.toneId || !sameTone(rig, target, lib, AU_SUPPORTED) || rig.au.id) {
        const spare = beforeId(tones);
        keepKnobs(spare);
        putTones({ ...tones, before: { ...makeTone(rig, lib, spare, spare), from: rig.toneId } });
      }
      const au = next.au.id;
      if (au) host.inLine(() => auTone('use', au, id)).catch(() => {});
      host.set(next); // 화면이 다시 그려지기를 기다리지 않고 바로 (목표에서 곧바로 녹음을 준비하므로)
      putRig(next);
      return true;
    };
    return {
      pick,
      wake: (id) => {
        const { rig, tones } = latest.current;
        if (!tones.list.some((x) => x.id === id) || host.taking()) return;
        if (rig.toneId !== id) pick(id); // 이미 이 톤이면 그 뒤에 만진 노브를 그대로 둠
        if (host.getState().phase === 'off') turnOn().catch(() => {});
      },
      save: (raw) => {
        const { rig, tones, lib } = latest.current;
        const name = cleanToneName(raw);
        if (!name || tones.list.length >= MAX_TONES) return false;
        const id = newId();
        keepKnobs(id);
        putList(putTone(tones.list, makeTone(rig, lib, id, name)));
        putRig({ ...rig, toneId: id });
        return true;
      },
      overwrite: (id) => {
        const { rig, tones, lib } = latest.current;
        keepKnobs(id);
        putList(tones.list.map((x) => (x.id === id ? makeTone(rig, lib, id, x.name) : x)));
        putRig({ ...rig, toneId: id });
      },
      rename: (id, name) => putList(renameTone(latest.current.tones.list, id, name)),
      remove: (id) => {
        host.inLine(() => dropAuTone(id)).catch(() => {});
        putList(latest.current.tones.list.filter((x) => x.id !== id));
      },
      merge: (more) => putList(mergeTones(latest.current.tones.list, more)),
    };
  }, [host, turnOn]);

  const value = useMemo(() => ({ ...state, rig, setRig, turnOn, turnOff, host, tones, tone: actions }), [state, rig, turnOn, turnOff, host, tones, actions]);
  return <RigContext.Provider value={value}>{children}</RigContext.Provider>;
}

export function useRig(): Ctx {
  const c = useContext(RigContext);
  if (!c) throw new Error('RigProvider is missing');
  return c;
}
