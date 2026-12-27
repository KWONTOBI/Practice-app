// 🎸 Rig 엔진 관리인: 앱에 하나뿐인 엔진을 켜고 끄고, 설정·파일이 바뀌면 바꿔 끼우고, 소리를 끊지 않고 녹음함.
// 화면(RigSheet)이 닫혀도 엔진은 여기 있어서 소리가 계속 남.
// 켜기·끄기·불러오기·녹음 준비가 겹치지 않게 모두 한 줄(queue)로 차례대로 함.
// 화면·소리 장치와 상관없는 순수 로직 (엔진은 밖에서 넣어 줌). 테스트: node src/tone.test.ts
import { awayCut, AWAY_QUIET_MS, createElsewhereCheck, createSilentCheck, DEFAULT_RIG, MicDenied, QUIET_PEAK, speakerLoop, type RigSettings } from './rig.ts';
import type { LoadReport, LiveHandlers, RigFiles, RigLive, Route, Meter, ToneTake, AuView, AwayInfo, NamLoad, AuLoad } from './live';

export type StartResult = 'ok' | 'denied' | 'error';
export type HostState = {
  phase: 'off' | 'starting' | 'on';
  route: Route | null;
  report: LoadReport;
  /** 이펙트 앱을 기다리는 중 */
  auBusy: boolean;
  /** 이펙트에 소리는 들어가는데 나오는 소리가 없음 (까닭 찾기용 숫자와 함께) */
  auSilent: { input: number; error: number } | null;
  /** 다른 앱을 보고 온 동안 소리가 끊겼음 (까닭 찾기용 숫자와 함께) */
  cut: AwayInfo | null;
  /** 자동이 듣는 입력은 조용한데 이 채널(0 = 1번)에서 소리가 남 */
  elsewhere: number | null;
};
export type HostDeps = {
  start: (rig: RigSettings, files: RigFiles, monitor: boolean, h: LiveHandlers) => Promise<{ live: RigLive; report: LoadReport }>;
  /** 보관함 id → 파일 주소 */
  uri: (id: string) => Promise<string | undefined>;
  /** 이 기기에서 NAM을 쓸 수 있는지 */
  nam: boolean;
  /** 앱 전체 소리 방식을 Rig가 잡음 / 놓음 (audio/session.ts) */
  claim: (own: boolean, restore?: boolean) => Promise<void>;
  wait?: (ms: number) => Promise<void>;
  now?: () => number;
};

const OFF: HostState = { phase: 'off', route: null, report: {}, auBusy: false, auSilent: null, cut: null, elsewhere: null };
const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));
type Loaded = { a: string; b: string; ir: string; au: string };
const wants = (r: RigSettings): Loaded => ({
  a: r.namA.id ? `${r.namA.id}/${r.namA.lite}` : '', b: r.namB.id ? `${r.namB.id}/${r.namB.lite}` : '', ir: r.irId ?? '', au: r.au.id ?? '',
});

export function createRigHost(d: HostDeps) {
  const wait = d.wait ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const now = d.now ?? Date.now;
  let rig = DEFAULT_RIG;
  let live: RigLive | null = null;
  /** 소리를 꺼 둔 채 녹음할 때 녹음 동안만 켜는 엔진 */
  let temp: RigLive | null = null;
  let tempDry = false;
  let taking = false; // 녹음 준비부터 끝까지
  let stale = false; // 녹음 중에 장치가 바뀜 → 녹음이 끝나면 다시 켬
  let paused = false;
  let away = false; // 다른 앱을 보는 중
  let heardAt = 0; // 그동안 마지막으로 연주 소리가 들어온 때
  let loaded = wants(DEFAULT_RIG);
  let state = OFF;
  const holds = new Set<string>();
  const subs = new Set<() => void>();
  const meters = new Set<(m: Meter) => void>();
  const silent = createSilentCheck();
  const plug = createElsewhereCheck();
  let takeElsewhere: number | null = null; // 이번 녹음에서 본 것

  const patch = (p: Partial<HostState>) => {
    state = { ...state, ...p };
    subs.forEach((f) => f());
  };
  let queue: Promise<unknown> = Promise.resolve();
  const run = <T>(job: () => Promise<T>): Promise<T> => {
    const p = queue.then(job);
    queue = p.catch(() => {});
    return p;
  };

  const uriOf = async (id: string | null) => (id ? d.uri(id).catch(() => undefined) : undefined);
  const filesOf = async (r: RigSettings): Promise<RigFiles> => ({
    namA: d.nam ? await uriOf(r.namA.id) : undefined, namB: d.nam ? await uriOf(r.namB.id) : undefined, ir: await uriOf(r.irId),
  });

  const checkPlug = (m: Meter) => {
    const at = plug.push(m);
    if (at !== null) takeElsewhere = at;
    else if (m.peak > 0.003) takeElsewhere = null;
    // 소리가 잠깐 멈춰도 안내가 깜빡이지 않게, 듣는 채널에 연주가 들어올 때까지 그대로 둠
    const next = at ?? (m.peak > 0.003 ? null : state.elsewhere);
    if (next !== state.elsewhere) patch({ elsewhere: next });
  };
  const resetPlug = () => {
    plug.reset();
    takeElsewhere = null;
    if (state.elsewhere !== null) patch({ elsewhere: null });
  };
  const onMeter = (m: Meter) => {
    checkPlug(m);
    const bad = rig.au.on && !!rig.au.id && !m.auDead && silent.push(m);
    if (bad && !state.auSilent) patch({ auSilent: { input: m.auIn ?? 0, error: m.auError ?? 0 } });
    if (!bad && state.auSilent) patch({ auSilent: null });
    if (!away) return meters.forEach((f) => f(m)); // 안 보이는 화면은 그리지 않음
    if (taking || (m.peak > QUIET_PEAK && !speakerLoop(state.route))) heardAt = now();
    else if (now() - heardAt > AWAY_QUIET_MS && !holds.has('away')) hold('away');
  };
  const onRoute = (route: Route) => {
    resetPlug();
    patch({ route });
  };

  const setPaused = async () => {
    if (!live || paused === holds.size > 0) return;
    paused = !paused;
    if (paused) {
      await live.pause().catch(() => {});
      await d.claim(false);
    } else {
      await d.claim(true);
      await live.resume().catch(() => {}); // 못 켜면 엔진이 스스로 다시 해 봄
    }
  };

  const hold = (why: string) => {
    holds.add(why);
    return run(setPaused);
  };

  const open = async (): Promise<StartResult> => {
    if (live) return 'ok';
    if (temp) return 'error';
    const r = rig;
    patch({ phase: 'starting' });
    await d.claim(true);
    try {
      const res = await d.start(r, await filesOf(r), true, { onMeter, onRoute, onStale: restart });
      live = res.live;
      loaded = wants(r);
      paused = false;
      silent.reset();
      resetPlug();
      patch({ phase: 'on', report: res.report, auSilent: null });
      live.set(rig, true); // 켜는 동안 바꾼 값
      await setPaused();
      return 'ok';
    } catch (e) {
      await d.claim(false, true);
      patch(OFF);
      return e instanceof MicDenied ? 'denied' : 'error';
    }
  };
  const shut = async () => {
    const l = live;
    live = null;
    paused = false;
    await l?.stop().catch(() => {});
  };
  /** 입력 장치가 바뀌어서 다시 켜기 (웹·윈도우) */
  function restart() {
    stale = true;
    run(async () => {
      if (!stale || !live || taking) return;
      stale = false;
      await shut();
      await wait(300);
      await open();
    });
  }

  /** 고른 파일이 지금 끼워져 있는 것과 다르면 바꿔 끼움 */
  const sync = () => run(async () => {
    if (!live) return;
    const l = live, r = rig, next = wants(r);
    const nam = async (slot: 0 | 1, key: 'a' | 'b') => {
      if (next[key] === loaded[key] || !d.nam) return;
      loaded = { ...loaded, [key]: next[key] };
      const s = slot === 0 ? r.namA : r.namB;
      const uri = await uriOf(s.id);
      const res = await l.loadNam(slot, uri, s.lite).catch((e: unknown): NamLoad => ({ ok: false, reason: 'notNam', detail: errorText(e) }));
      patch({ report: { ...state.report, [key]: uri ? res : undefined } });
    };
    await nam(0, 'a');
    await nam(1, 'b');
    if (next.ir !== loaded.ir) {
      loaded = { ...loaded, ir: next.ir };
      const uri = await uriOf(r.irId);
      const ok = await l.loadIr(uri).catch(() => false);
      patch({ report: { ...state.report, irOk: uri ? ok : undefined } });
    }
    if (next.au !== loaded.au) {
      loaded = { ...loaded, au: next.au };
      patch({ auBusy: true, auSilent: null });
      const res = await l.loadAu(r.au.id).catch((e: unknown): AuLoad => ({ ok: false, reason: 'failed', detail: errorText(e) }));
      silent.reset();
      patch({ auBusy: false, report: { ...state.report, au: r.au.id ? res : undefined } });
    }
  });

  return {
    getState: () => state,
    subscribe: (f: () => void) => {
      subs.add(f);
      return () => { subs.delete(f); };
    },
    /** 0.05초마다 오는 미터 값 (자주 와서 상태와 따로) */
    onMeter: (f: (m: Meter) => void) => {
      meters.add(f);
      return () => { meters.delete(f); };
    },
    /** 설정 바꾸기: 켜져 있으면 바로 반영 */
    set: (next: RigSettings) => {
      if (next.channel !== rig.channel) resetPlug();
      rig = next;
      if (live) live.set(next, true);
      else if (temp && !tempDry) temp.set(next, next.monitor);
      return sync();
    },
    /** 같은 이펙트를 다시 불러오기 (이펙트 앱이 멈췄을 때) */
    reloadAu: () => {
      loaded = { ...loaded, au: '?' };
      return sync();
    },
    /** 엔진 일과 겹치지 않게 차례대로 할 일 (🎚 내 톤: 파일을 바꾸기 전에 이펙트 앱의 노브부터 저장·되돌리기) */
    inLine: run,
    turnOn: () => run(open),
    turnOff: () => run(async () => {
      if (!live || taking) return;
      await shut();
      await d.claim(false, true);
      patch(OFF);
    }),
    /** 잠깐 멈춤 (Rig의 소리를 나눠 들을 수 없는 튜너가 마이크를 쓸 때). 멈춘 까닭이 모두 풀려야 다시 소리가 남 */
    hold,
    release: (why: string, afterMs = 0) => {
      if (!holds.delete(why)) return Promise.resolve();
      return run(async () => {
        if (afterMs && live && paused) await wait(afterMs); // 튜너 마이크가 완전히 꺼질 때까지
        await setPaused();
      });
    },
    /** 다른 앱을 보러 감(true) / 돌아옴(false). 소리는 계속 나고, 막혀 있거나(하울링) 오래 조용할 때만 쉼 */
    setAway: (on: boolean): Promise<void> => {
      away = on;
      heardAt = now();
      if (on) return live && !taking && speakerLoop(state.route) ? hold('away') : Promise.resolve();
      holds.delete('away');
      return run(async () => {
        const was = paused;
        await setPaused();
        // 전화 같은 것이 소리를 가져갔다가 끝났다고 안 알려 줄 때가 있음 → 돌아왔을 때 확인해서 다시 켬
        if (!live || was || paused) return;
        await live.resume().catch(() => {});
        const info = live.awayInfo?.() ?? null;
        const cut = awayCut(info) ? info : null;
        if (cut || state.cut) patch({ cut });
      });
    },
    /** 🎤 튜너가 Rig의 생소리를 같이 듣기 (Rig 소리는 안 멈춤). 꺼져 있거나 못 하는 빌드면 null */
    tap: (cb: (samples: Float32Array, sampleRate: number) => void) =>
      run(async (): Promise<(() => void) | null> => (live && !paused && live.tapInput ? live.tapInput(cb) : null)),
    /** 이펙트 앱 화면 띄우기. 닫을 때까지 기다리므로 줄에 세우지 않음 */
    showAuView: async (): Promise<AuView> => {
      await run(async () => {});
      return live ? live.showAuView() : { ok: false, reason: 'stopped' };
    },

    // ---------- ⏺ 녹음
    /** 지금 녹음하면 이 엔진으로 하게 되는지 (켜는 중이면 다 켜질 때까지 기다림) */
    ready: () => run(async () => !!live),
    taking: () => taking,
    /** 녹음 준비. 켜져 있으면 그 엔진에서 바로(소리가 안 끊김), 꺼져 있으면 녹음하는 동안만 켬. dry = 효과 없이.
     *  돌려주는 값: 입력 장치 이름 (웹·윈도우만) */
    prepareTake: (dry: boolean) => run(async (): Promise<string | undefined> => {
      taking = true;
      try {
        if (!live) {
          await d.claim(true);
          tempDry = dry;
          const r = dry ? { ...DEFAULT_RIG, channel: rig.channel } : rig;
          temp = (await d.start(r, dry ? {} : await filesOf(r), !dry && r.monitor, { onMeter: checkPlug })).live;
        }
        const e = live ?? temp!;
        await e.prepareRecording(dry);
        return e.input;
      } catch (e) {
        await endTake(false).catch(() => {});
        if (!live) await d.claim(false, true); // 엔진을 켜다 실패했으면 소리 장치를 돌려줌
        throw e;
      }
    }),
    startTake: () => {
      resetPlug();
      return (live ?? temp)?.startRecording();
    },
    finishTake: (keep: boolean) => run(() => endTake(keep)),
  };

  async function endTake(keep: boolean): Promise<ToneTake> {
    const e = live ?? temp;
    taking = false;
    try {
      const at = takeElsewhere;
      const r: ToneTake = e ? await e.finishRecording(keep) : { uri: null, clipped: false, interrupted: true };
      return at === null ? r : { ...r, elsewhere: at };
    } finally {
      if (temp) {
        const x = temp;
        temp = null;
        resetPlug();
        await x.stop().catch(() => {});
        await d.claim(false, true);
      }
      if (stale) restart();
    }
  }
}

export type RigHost = ReturnType<typeof createRigHost>;
