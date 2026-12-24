// 🎸 Rig 창: 입력(인터페이스·폰 마이크) 확인 + 데시벨 미터 → NAM A·B(Full/Lite, 섞기) → IR → 음량 → 들어보기·녹음
// 아이폰·아이패드·안드로이드: live.ts (네이티브 엔진), 웹: live.web.ts (같은 NAM 엔진을 wasm으로)
// 🔌 외부 이펙트(AUv3): 아이폰·아이패드에 설치된 효과 앱 하나를 NAM 앞이나 맨 뒤에 끼움 (화면 열기로 노브 조절)
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { CButton, CrayonBox, CText, Label, OptionChips } from './crayon';
import { KIND_ICON, LibraryPanel } from './LibrarySheet';
import {
  AU_SUPPORTED, listAudioUnits, NAM_SUPPORTED, startLive, type AuInfo, type AuLoad, type LoadReport, type Meter, type NamLoad, type RigLive, type Route,
} from '../tone/live';
import {
  CHANNEL_AUTO, CHANNEL_MIX, createMeterWindow, INPUT_STEPS, meterAdvice, meterBar, NAM_MIX_STEPS, toDb, type MeterAdvice, type RigSettings,
} from '../tone/rig';
import { LEVEL_STEPS, MIX_STEPS } from '../tone/tone';
import { rigFiles } from '../tone/useToneRecorder';
import { findItem, type Kind, type LibItem } from '../library/library';
import { useLibrary } from '../library/LibraryProvider';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { useDialog } from '../dialog';

const WEB = Platform.OS === 'web';
type Slot = 0 | 1;
type Picking = { kind: Kind; slot?: Slot } | { kind: 'au' } | null;

export function RigSheet({ visible, onClose, rig, onChange, busy }: {
  visible: boolean; onClose: () => void; rig: RigSettings; onChange: (r: RigSettings) => void;
  /** 녹음·카운트인 중이면 켜기를 막음 (마이크를 둘이 같이 쓰지 않게) */
  busy: boolean;
}) {
  const { t } = useI18n();
  const { showDialog: notify, dialogView } = useDialog();
  const { lib, uriOf } = useLibrary();
  const live = useRef<RigLive | null>(null);
  const [running, setRunning] = useState(false);
  const [starting, setStarting] = useState(false);
  const [hear, setHear] = useState(false);
  const [route, setRoute] = useState<Route | null>(null);
  const routeNow = useRef<Route | null>(null);
  const [meterRaw, setMeter] = useState<{
    now: number; peak: number; rms: number; clip: boolean; channel: number; channels: number; auDead: boolean; overload: boolean;
  } | null>(null);
  const [report, setReport] = useState<LoadReport>({});
  const [picking, setPicking] = useState<Picking>(null);
  /** 설치된 효과 앱 목록 (null = 찾는 중) */
  const [auList, setAuList] = useState<AuInfo[] | null>(null);
  const [auBusy, setAuBusy] = useState(false);
  const [auNote, setAuNote] = useState<string | null>(null);
  const win = useRef(createMeterWindow());
  const clipUntil = useRef(0);

  const stopLive = () => {
    live.current?.stop();
    live.current = null;
    setRunning(false);
    setMeter(null);
    win.current.reset();
  };
  // 창을 닫거나 녹음을 시작하면 끄기 (엔진만 끄고, 화면 표시는 아래 active로 계산)
  useEffect(() => {
    if (visible && !busy) return;
    live.current?.stop();
    live.current = null;
    win.current.reset();
  }, [visible, busy]);
  const active = running && visible && !busy;
  // 닫을 때 끄기 (다시 열면 꺼진 상태로 시작)
  const close = () => {
    stopLive();
    setPicking(null);
    onClose();
  };
  const meter = active ? meterRaw : null;
  const hearing = hear && active;
  useEffect(() => () => live.current?.stop(), []);
  // 켜져 있는 동안 설정을 바꾸면 바로 반영
  useEffect(() => { live.current?.set(rig, hear); }, [rig, hear]);

  const onMeter = (m: Meter) => {
    win.current.push(m.peak, m.rms);
    if (m.clip) clipUntil.current = Date.now() + 1500;
    setMeter({
      now: toDb(m.peak), peak: win.current.peakDb(), rms: win.current.rmsDb(),
      clip: Date.now() < clipUntil.current, channel: m.channel, channels: m.channels, auDead: !!m.auDead, overload: !!m.overload,
    });
  };

  // 스피커로 내 소리를 들으면 삐- 소리(하울링). 폰 마이크 + 폰 스피커면 듣기를 막음
  const speakerLoop = (r: Route | null) => !!r && r.input.type === 'builtIn' && (r.output.type === 'builtIn' || r.output.type === 'receiver');

  const loopText = WEB ? t('내장 마이크와 내장 스피커를 같이 쓰면 삐- 소리(하울링)가 나서 내 소리 듣기를 꺼 둬요.') : t('폰 마이크로 받은 소리를 폰 스피커로 들으면 삐- 소리(하울링)가 나요.');

  const start = async (withHear: boolean) => {
    if (starting) return;
    stopLive();
    setStarting(true);
    try {
      const files = await rigFiles(rig, lib, uriOf);
      const res = await startLive(rig, files, false, {
        onMeter,
        onRoute: (r) => {
          routeNow.current = r;
          setRoute(r);
          // 이어폰을 빼서 스피커로 바뀌면 듣기 끄기
          if (speakerLoop(r)) setHear(false);
        },
      });
      live.current = res.live;
      setReport(res.report);
      setRunning(true);
      setAuNote(null);
      const hearNow = withHear && !speakerLoop(routeNow.current);
      setHear(hearNow);
      res.live.set(rig, hearNow); // 듣기를 켠 채 껐다 켜면 값이 그대로라 저절로 전해지지 않음
      if (withHear && speakerLoop(routeNow.current)) {
        notify(t('이어폰을 껴 주세요'), loopText);
      }
    } catch {
      notify(t('마이크 권한이 필요해요'), t('설정 > 앱 > 마이크에서 허용해 주세요.'));
    } finally {
      setStarting(false);
    }
    return live.current;
  };

  const toggleHear = () => {
    if (hearing) return setHear(false);
    if ((active || !WEB) && speakerLoop(route)) {
      return notify(t('이어폰을 껴 주세요'), loopText);
    }
    if (!active) return start(true);
    setHear(true);
  };

  // 켜져 있는 동안 파일을 바꾸면 엔진에도 바로
  const reloadNam = async (slot: Slot, id: string | null, lite: boolean) => {
    const l = live.current;
    if (!l) return;
    const it = findItem(lib, id);
    const uri = it ? await uriOf(it).catch(() => undefined) : undefined;
    const r = await l.loadNam(slot, uri, lite).catch((e: unknown): NamLoad => ({ ok: false, reason: 'notNam', detail: e instanceof Error ? e.message : String(e) }));
    setReport((p) => ({ ...p, [slot === 0 ? 'a' : 'b']: uri ? r : undefined }));
  };
  const reloadIr = async (id: string | null) => {
    const l = live.current;
    if (!l) return;
    const it = findItem(lib, id);
    const uri = it ? await uriOf(it).catch(() => undefined) : undefined;
    const ok = await l.loadIr(uri).catch(() => false);
    setReport((p) => ({ ...p, irOk: uri ? ok : undefined }));
  };

  // turnOn: 보관함에서 새 파일을 골랐을 때는 '녹음할 때 Rig 소리로 녹음'도 켬
  // (사용자: NAM을 골랐는데 녹음은 쌩소리 → 기본값이 꺼져 있어서였음)
  const setSlot = (slot: Slot, id: string | null, lite: boolean, turnOn = false) => {
    const key = slot === 0 ? 'namA' : 'namB';
    onChange({ ...rig, [key]: { id, lite }, ...(turnOn ? { on: true } : {}) });
    reloadNam(slot, id, lite);
  };
  const setIr = (id: string | null, turnOn = false) => {
    onChange({ ...rig, irId: id, ...(turnOn ? { on: true } : {}) });
    reloadIr(id);
  };
  // ---------- 🔌 외부 이펙트 (AUv3)
  const reloadAu = async (id: string | null) => {
    const l = live.current;
    if (!l) return;
    setAuBusy(true);
    const r = await l.loadAu(id).catch((e: unknown): AuLoad => ({ ok: false, reason: 'failed', detail: e instanceof Error ? e.message : String(e) }));
    setReport((p) => ({ ...p, au: id ? r : undefined }));
    setAuBusy(false);
  };
  const setAu = (info: AuInfo | null) => {
    onChange({ ...rig, au: { ...rig.au, id: info?.id ?? null, name: info?.name ?? '', on: true }, ...(info ? { on: true } : {}) });
    setAuNote(null);
    reloadAu(info?.id ?? null);
  };
  const pickAu = async () => {
    setPicking({ kind: 'au' });
    setAuList(null);
    setAuList(await listAudioUnits().catch(() => []));
  };
  // 효과 앱 화면(노브): 엔진이 꺼져 있으면 켜고, 이어폰·인터페이스면 내 소리도 들으면서 돌릴 수 있게
  const openAuView = async () => {
    if (auBusy) return;
    setAuNote(null);
    const l = active ? live.current : await start(false);
    if (!l) return;
    if (!speakerLoop(routeNow.current)) setHear(true);
    setAuBusy(true);
    const r = await l.showAuView().catch(() => ({ ok: false as const, reason: 'none' as const }));
    setAuBusy(false);
    if (!r.ok && r.reason === 'noView') setAuNote(t('이 이펙트는 따로 화면이 없어요.'));
    else if (!r.ok && r.reason !== 'stopped') setAuNote(t('이펙트를 불러오지 못해서 화면을 열 수 없어요.'));
  };
  const auLoadText = (r: AuLoad | undefined) => {
    if (!r || r.ok || r.reason === 'stopped') return null;
    if (r.reason === 'timeout') return t('이펙트 앱이 너무 늦게 떠요. 다시 골라 보세요.');
    if (r.reason === 'noInput') return t('소리를 받지 않는 앱(악기)이라 쓸 수 없어요.');
    return `${t('불러오지 못했어요')}${r.detail ? ` (${t('자세히')}: ${r.detail})` : ''}`;
  };

  const onPick = (it: LibItem) => {
    if (!picking || picking.kind === 'au') return;
    if (it.kind === 'nam' && picking.slot !== undefined) setSlot(picking.slot, it.id, (picking.slot === 0 ? rig.namA : rig.namB).lite, true);
    if (it.kind === 'ir') setIr(it.id, true);
    setPicking(null);
  };

  // ---------- 화면 조각
  const builtInMic = !route || route.input.type === 'builtIn';
  const advice: MeterAdvice | null = meter ? meterAdvice(meter.peak, meter.rms) : null;
  const adviceText = (a: MeterAdvice) =>
    a === 'hot' ? (builtInMic ? t('너무 커요! 악기에서 폰을 조금 멀리 두세요.') : t('너무 커요! 인터페이스의 게인(입력 크기)을 낮춰 주세요.'))
      : a === 'low' ? (builtInMic ? t('조금 작아요. 폰을 악기에 조금 가까이 두세요.') : t('조금 작아요. 인터페이스의 게인을 올려 주세요.'))
      : a === 'silent' ? t('소리가 들어오지 않아요. 연주해 보세요.')
      : t('좋아요! 이 거리(크기)로 연주하세요.');
  const adviceColor = (a: MeterAdvice) => (a === 'hot' ? colors.red : a === 'ok' ? colors.green : colors.orange);

  const inputName = route
    ? route.input.type === 'builtIn' ? (WEB ? route.input.name || t('브라우저 마이크') : t('폰 내장 마이크'))
      : route.input.type === 'usb' ? t('오디오 인터페이스: {name}', { name: route.input.name })
      : route.input.type === 'none' ? t('입력 장치가 없어요')
      : route.input.name
    : WEB ? t('브라우저 마이크') : null;
  const outputName = route
    ? route.output.type === 'builtIn' || route.output.type === 'receiver' ? (WEB ? route.output.name : t('폰 스피커'))
      : route.output.type === 'usb' ? t('오디오 인터페이스: {name}', { name: route.output.name })
      : route.output.name || null
    : null;

  const channels = meter?.channels ?? route?.input.channels ?? 1;
  const channelOptions = [
    { id: CHANNEL_AUTO, label: t('자동') },
    ...(channels > 1 ? [{ id: CHANNEL_MIX, label: t('모두 섞기') }] : []),
    ...Array.from({ length: Math.min(channels, 8) }, (_, i) => ({ id: i, label: `${i + 1}` })),
  ];

  const namLine = (slot: Slot) => {
    const sl = slot === 0 ? rig.namA : rig.namB;
    const it = findItem(lib, sl.id);
    const r = slot === 0 ? report.a : report.b;
    const notes: string[] = [];
    if (r && !r.ok) notes.push(`⚠️ ${t('불러오지 못했어요')}${r.detail ? ` (${t('자세히')}: ${r.detail})` : ''}`);
    if (r?.ok && sl.lite && r.slimmable) notes.push(t('Lite: 작은 모델로 가볍게 계산해요'));
    if (r?.ok && sl.lite && r.halfRate) notes.push(t('Lite: 절반 속도로 가볍게 계산해요 (고음이 조금 덜 나요)'));
    if (r?.ok && r.rateMismatch) notes.push(t('모델과 기기의 샘플레이트가 달라 소리가 조금 다를 수 있어요'));
    return (
      <CrayonBox key={slot} color={colors.card} shadow={it ? colors.green : colors.inkSoft} style={{ marginTop: 10 }}>
        <CText bold style={s.file} numberOfLines={2}>
          {`${slot === 0 ? 'A' : 'B'} · ${it ? `${KIND_ICON.nam} ${it.name}` : t('비어 있어요')}`}
        </CText>
        {notes.map((n) => <CText key={n} style={s.small}>{n}</CText>)}
        <View style={s.row}>
          <CButton small label={`📚 ${t('NAM 불러오기')}`} onPress={() => setPicking({ kind: 'nam', slot })} color={colors.yellow} />
          {it && <CButton small label={t('비우기')} onPress={() => setSlot(slot, null, sl.lite)} color={colors.card} />}
        </View>
        {it && (
          <OptionChips options={[{ id: 'full', label: 'Full' }, { id: 'lite', label: 'Lite' }] as const}
            value={sl.lite ? 'lite' : 'full'} onChange={(v) => setSlot(slot, sl.id, v === 'lite')} label={t('{slot} 계산 방식', { slot: slot === 0 ? 'A' : 'B' })} />
        )}
      </CrayonBox>
    );
  };

  const ir = findItem(lib, rig.irId);
  const hasA = !!findItem(lib, rig.namA.id), hasB = !!findItem(lib, rig.namB.id);
  const onOff = [{ id: 'on', label: t('켜기') }, { id: 'off', label: t('끄기') }] as const;
  const auText = auLoadText(report.au);

  const auPicker = (
    <View>
      <CButton small label={`← ${t('Rig로 돌아가기')}`} onPress={() => setPicking(null)} color={colors.card} style={{ alignSelf: 'flex-start' }} />
      <CText bold style={[s.file, { marginTop: 10 }]}>{t('외부 이펙트 불러오기')}</CText>
      {auList === null ? (
        <CText style={s.small}>{t('찾는 중…')}</CText>
      ) : auList.length === 0 ? (
        <CText style={s.small}>{t('설치된 이펙트 앱이 없어요. AUv3를 지원하는 앱(예: AmpliTube TONEX, TH-U)을 설치하고 한 번 열어 주세요.')}</CText>
      ) : (
        auList.map((a) => (
          <CrayonBox key={a.id} color={colors.card} shadow={a.id === rig.au.id ? colors.green : colors.inkSoft} style={{ marginTop: 10 }}>
            <CText bold style={s.file} numberOfLines={2}>{`🔌 ${a.name}`}</CText>
            {!!a.maker && <CText style={s.small}>{a.maker}</CText>}
            <View style={s.row}>
              <CButton small label={a.id === rig.au.id ? `✓ ${t('쓰는 중')}` : t('고르기')}
                onPress={() => { setAu(a); setPicking(null); }} color={colors.yellow} />
            </View>
          </CrayonBox>
        ))
      )}
    </View>
  );

  return (
    <Sheet visible={visible} onClose={close} title="🎸 Rig" overlay={dialogView}>
      {picking?.kind === 'au' ? auPicker : picking ? (
        <View>
          <CButton small label={`← ${t('Rig로 돌아가기')}`} onPress={() => setPicking(null)} color={colors.card} style={{ alignSelf: 'flex-start' }} />
          <CText bold style={[s.file, { marginTop: 10 }]}>
            {picking.kind === 'ir' ? t('IR 고르기') : t('NAM {slot} 고르기', { slot: picking.slot === 1 ? 'B' : 'A' })}
          </CText>
          <LibraryPanel kinds={[picking.kind]} initialKind={picking.kind} pick={onPick} notify={notify}
            selectedId={picking.kind === 'ir' ? rig.irId : picking.slot === 1 ? rig.namB.id : rig.namA.id} />
        </View>
      ) : (<>
      <CText style={s.intro}>{t('기타 소리를 앰프(NAM)·캐비닛(IR)에 통과시켜 듣고 녹음해요. 마이크로 연주하는 악기는 둘 다 끄고 써도 돼요.')}</CText>

      {/* ---------- 입력 */}
      <Label>{`🎤 ${t('입력')}`}</Label>
      <CrayonBox color={colors.card} shadow={colors.inkSoft}>
        {inputName ? <CText bold style={s.file}>{inputName}</CText> : <CText style={s.small}>{t('켜면 입력 장치를 찾아요')}</CText>}
        {outputName && <CText style={s.small}>{`🔈 ${outputName}`}</CText>}
        <CText style={s.small}>{WEB ? t('입력·출력 장치는 ⚙️ 설정에서 바꿀 수 있어요.') : t('오디오 인터페이스를 꽂으면 입력·출력이 자동으로 인터페이스로 바뀌어요.')}</CText>

        <View style={s.meterBox} accessibilityRole="progressbar" accessibilityLabel={t('입력 크기')}
          accessibilityValue={meter ? { text: `${Math.round(meter.now)} dB` } : undefined}>
          <View style={[s.meterFill, {
            width: `${Math.round(meterBar(meter?.now ?? -60) * 100)}%`,
            backgroundColor: meter && meter.now >= -1 ? colors.red : meter && meter.now >= -12 ? colors.orange : colors.green,
          }]} />
          <View style={[s.meterMark, { left: `${Math.round(meterBar(-12) * 100)}%` }]} />
          <View style={[s.meterMark, { left: `${Math.round(meterBar(-1) * 100)}%`, backgroundColor: colors.red }]} />
        </View>
        <CText style={s.small}>{meter ? `${t('지금')} ${Math.round(meter.now)} dB · ${t('최고')} ${Math.round(meter.peak)} dB` : '— dB'}</CText>
        {advice && <CText bold style={[s.advice, { color: adviceColor(advice) }]} accessibilityLiveRegion="polite">{adviceText(advice)}</CText>}

        <View style={s.row}>
          <CButton small label={active ? `■ ${t('끄기')}` : `▶ ${t('입력 켜기')}`} onPress={active ? stopLive : () => start(false)}
            disabled={busy || starting} color={active ? colors.red : colors.yellow} />
          <CButton small label={hearing ? `🎧 ${t('내 소리 끄기')}` : `🎧 ${t('내 소리 듣기')}`} onPress={toggleHear}
            disabled={busy || starting} color={hearing ? colors.sky : colors.card} />
        </View>
        {/* 두 버튼이 무엇이 다른지 (사용자: "들어보기의 역할을 모르겠어") */}
        <CText style={s.small}>{t('▶ 입력 켜기: 미터로 들어오는 크기만 봐요 (소리는 안 나요).')}</CText>
        <CText style={s.small}>{t('🎧 내 소리 듣기: 지금 연주를 NAM·IR을 거친 소리로 이어폰에서 들어요. 녹음은 하지 않아요.')}</CText>
        {busy && <CText style={s.small}>{t('녹음 중에는 켤 수 없어요.')}</CText>}
        {meter?.clip && <CText bold style={s.warn} accessibilityLiveRegion="polite">🔴 {t('소리가 너무 커서 찢어질 수 있어요. 음량을 낮춰 주세요.')}</CText>}
      </CrayonBox>

      {!WEB && channels > 1 && (
        <>
          <Label>{t('입력 채널')}</Label>
          <OptionChips options={channelOptions} value={rig.channel} onChange={(channel) => onChange({ ...rig, channel })} label={t('입력 채널')} />
          {rig.channel === CHANNEL_AUTO && meter && <CText style={s.small}>{t('지금 {n}번 채널을 쓰고 있어요', { n: meter.channel + 1 })}</CText>}
        </>
      )}
      <Label>{t('입력 크기')}</Label>
      <OptionChips options={INPUT_STEPS.map((d) => ({ id: d, label: `${d > 0 ? '+' : ''}${d}dB` }))}
        value={rig.inputGainDb} onChange={(inputGainDb) => onChange({ ...rig, inputGainDb })} label={t('입력 크기')} />

      {/* ---------- NAM */}
      <Label>{`🧠 NAM (${t('앰프')})`}</Label>
      {NAM_SUPPORTED ? (
        <>
          {namLine(0)}
          {namLine(1)}
          {(hasA || hasB) && (
            <>
              <OptionChips options={onOff} value={rig.namOn ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, namOn: v === 'on' })} label="NAM" />
              {hasA && hasB && (
                <>
                  <Label>{t('A·B 섞기')}</Label>
                  <OptionChips options={NAM_MIX_STEPS.map((m) => ({
                    id: m, label: m === 0 ? t('A만') : m === 1 ? t('B만') : `A${Math.round((1 - m) * 100)}:B${Math.round(m * 100)}`,
                  }))} value={rig.namMix} onChange={(namMix) => onChange({ ...rig, namMix })} label={t('A·B 섞기')} />
                </>
              )}
              {meter?.overload && <CText bold style={s.warn} accessibilityLiveRegion="polite">⚠️ {t('계산이 벅차서 소리가 끊길 수 있어요. NAM을 Lite로 바꾸거나 하나만 써 보세요.')}</CText>}
              <CText style={s.small}>{t('Full은 원래 소리 그대로, Lite는 배터리·열을 아끼는 가벼운 계산이에요.')}</CText>
            </>
          )}
        </>
      ) : (
        <CText style={s.small}>{t('이 브라우저에서는 NAM을 쓸 수 없어요. 크롬·엣지·사파리를 최신으로 업데이트해 주세요.')}</CText>
      )}

      {/* ---------- IR */}
      <Label>{`🔊 IR (${t('캐비닛')})`}</Label>
      <CrayonBox color={colors.card} shadow={ir ? colors.green : colors.inkSoft}>
        <CText bold style={s.file} numberOfLines={2}>{ir ? `${KIND_ICON.ir} ${ir.name}${ir.ms !== undefined ? ` · ${ir.ms}ms` : ''}` : t('비어 있어요')}</CText>
        {report.irOk === false && <CText style={s.warn}>⚠️ {t('불러오지 못했어요')}</CText>}
        <View style={s.row}>
          <CButton small label={`📚 ${t('IR 불러오기')}`} onPress={() => setPicking({ kind: 'ir' })} color={colors.yellow} />
          {ir && <CButton small label={t('비우기')} onPress={() => setIr(null)} color={colors.card} />}
        </View>
      </CrayonBox>
      {ir && (
        <>
          <OptionChips options={onOff} value={rig.irOn ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, irOn: v === 'on' })} label="IR" />
          <Label>{t('섞는 양')}</Label>
          <OptionChips options={MIX_STEPS.map((m) => ({ id: m, label: `${Math.round(m * 100)}%` }))}
            value={rig.irMix} onChange={(irMix) => onChange({ ...rig, irMix })} label={t('섞는 양')} />
        </>
      )}

      {/* ---------- 🔌 외부 이펙트 (AUv3) */}
      {AU_SUPPORTED && (
        <>
          <Label>{`🔌 ${t('외부 이펙트')} (AUv3)`}</Label>
          <CrayonBox color={colors.card} shadow={rig.au.id ? colors.green : colors.inkSoft}>
            <CText bold style={s.file} numberOfLines={2}>{rig.au.id ? `🔌 ${rig.au.name || rig.au.id}` : t('비어 있어요')}</CText>
            {auBusy && <CText style={s.small}>{t('이펙트 앱을 기다리는 중…')}</CText>}
            {auText && <CText style={s.warn}>⚠️ {auText}</CText>}
            {meter?.auDead && <CText bold style={s.warn} accessibilityLiveRegion="polite">⚠️ {t('이펙트 앱이 멈췄어요. 이펙트 없이 계속돼요. 다시 고르면 다시 켜져요.')}</CText>}
            {auNote && <CText style={s.small}>{auNote}</CText>}
            <View style={s.row}>
              <CButton small label={`🔌 ${t('외부 이펙트 불러오기')}`} onPress={pickAu} disabled={auBusy} color={colors.yellow} />
              {rig.au.id && <CButton small label={`🎛 ${t('화면 열기')}`} onPress={openAuView} disabled={busy || auBusy || starting} color={colors.sky} />}
              {rig.au.id && <CButton small label={t('비우기')} onPress={() => setAu(null)} disabled={auBusy} color={colors.card} />}
            </View>
            <CText style={s.small}>{t('이 기기에 설치된 이펙트 앱(AUv3)을 Rig 안에서 써요. 화면 열기로 노브를 돌리면 다음에도 그대로 기억해요.')}</CText>
          </CrayonBox>
          {rig.au.id && (
            <>
              <OptionChips options={onOff} value={rig.au.on ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, au: { ...rig.au, on: v === 'on' } })} label={t('외부 이펙트')} />
              <Label>{t('위치')}</Label>
              <OptionChips options={[{ id: 'pre', label: t('NAM 앞') }, { id: 'post', label: t('맨 뒤') }] as const}
                value={rig.au.post ? 'post' : 'pre'} onChange={(v) => onChange({ ...rig, au: { ...rig.au, post: v === 'post' } })} label={t('위치')} />
              <CText style={s.small}>{t('앰프 앱이면 맨 뒤(NAM·IR은 끄기), 컴프레서·드라이브 페달 앱이면 NAM 앞이 좋아요.')}</CText>
            </>
          )}
        </>
      )}

      {/* ---------- 출력·녹음 */}
      <Label>{t('음량')}</Label>
      <OptionChips options={LEVEL_STEPS.map((d) => ({ id: d, label: `${d > 0 ? '+' : ''}${d}dB` }))}
        value={rig.levelDb} onChange={(levelDb) => onChange({ ...rig, levelDb })} label={t('음량')} />

      <Label>{`⏺ ${t('녹음할 때 Rig 소리로 녹음')}`}</Label>
      <OptionChips options={onOff} value={rig.on ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, on: v === 'on' })} label={t('녹음할 때 Rig 소리로 녹음')} />
      {rig.on && (
        <>
          <Label>{`🎧 ${t('녹음할 때 내 소리 듣기')}`}</Label>
          <OptionChips options={onOff} value={rig.monitor ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, monitor: v === 'on' })} label={t('녹음할 때 내 소리 듣기')} />
          <CText style={s.warn}>⚠️ {t('스피커로 들으면 삐- 소리(하울링)가 날 수 있어요. 꼭 이어폰을 끼고 켜세요.')}</CText>
          {WEB && <CText style={s.small}>{loopText}</CText>}
        </>
      )}
      <CText style={s.small}>{WEB ? t('브라우저에서는 내 소리가 조금 늦게 들릴 수 있어요.') : t('블루투스 이어폰은 내 소리가 늦게 들려요. 유선 이어폰이 좋아요.')}</CText>
      </>)}
    </Sheet>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 18, marginTop: 4 },
  file: { fontSize: 17, marginBottom: 4 },
  small: { fontSize: 15, color: colors.inkSoft, marginTop: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  warn: { fontSize: 15, color: colors.red, marginTop: 4 },
  advice: { fontSize: 17, marginTop: 4 },
  meterBox: { height: 18, borderWidth: 2, borderColor: colors.ink, borderRadius: 9, overflow: 'hidden', marginTop: 10, backgroundColor: colors.paper },
  meterFill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  meterMark: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.inkSoft },
});
