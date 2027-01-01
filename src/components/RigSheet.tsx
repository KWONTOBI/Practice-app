// 🎸 Rig 창: 소리 켜기 + 내 톤 + 입력(인터페이스·폰 마이크)·데시벨 미터 → NAM A·B(Full/Lite, 섞기) → IR → 이펙터 → 외부 이펙트 → 음량·녹음
// 여기는 조절하는 화면일 뿐, 엔진은 RigProvider(앱 맨 위)에 있음 → 이 창을 닫아도 소리는 계속 남
// 아이폰·아이패드·안드로이드: live.ts (네이티브 엔진), 웹: live.web.ts (같은 NAM 엔진을 wasm으로)
// 🔌 외부 이펙트(AUv3): 아이폰·아이패드에 설치된 효과 앱 하나를 NAM 앞이나 맨 뒤에 끼움 (화면 열기로 노브 조절)
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { Sheet } from './Sheet';
import { CButton, CrayonBox, CText, Label, OptionChips } from './crayon';
import { FxPanel } from './FxPanel';
import { AmpIcon } from './AmpIcon';
import { KIND_ICON, LibraryPanel } from './LibrarySheet';
import { TonePanel } from './TonePanel';
import { AU_SUPPORTED, fxSupported, listAudioUnits, NAM_SUPPORTED, setUsbDirect, soundHealth, usbDirect, type AuInfo, type AuLoad } from '../tone/live';
import {
  CHANNEL_AUTO, CHANNEL_MIX, channelLabel, createMeterWindow, heardChannels, INPUT_STEPS, MAX_CHANNEL, meterAdvice, meterBar, NAM_MIX_STEPS, speakerLoop, toDb, type MeterAdvice, type RigSettings,
} from '../tone/rig';
import { LEVEL_STEPS, MIX_STEPS } from '../tone/tone';
import { useRig } from '../tone/RigProvider';
import { findItem, type Kind, type LibItem } from '../library/library';
import { useLibrary } from '../library/LibraryProvider';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { ON_MAC } from '../mac';
import { SOUND_DIAG } from '../features';
import { useDialog } from '../dialog';

const WEB = Platform.OS === 'web';
const DESK = WEB || ON_MAC; // 컴퓨터: '폰'이라고 말하지 않음
type Slot = 0 | 1;
type Picking = { kind: Kind; slot?: Slot } | { kind: 'au' } | null;

export function RigSheet({ visible, onClose, busy }: {
  visible: boolean; onClose: () => void;
  /** 녹음·카운트인 중: 소리를 켜거나 끄지 못하게 (녹음이 끊기지 않게) */
  busy: boolean;
}) {
  const { t } = useI18n();
  const { showDialog: notify, dialogView } = useDialog();
  const { lib } = useLibrary();
  const { rig, setRig: onChange, phase, route, report, auBusy, auSilent, cut, elsewhere, turnOn, turnOff, host } = useRig();
  const active = phase === 'on';
  const starting = phase === 'starting';
  const [meterRaw, setMeter] = useState<{
    now: number; peak: number; rms: number; clip: boolean; channel: number; channels: number; auDead: boolean; overload: boolean; howl: boolean;
    /** 안드로이드만: 소리 계산이 벅찬 정도, 끊긴 횟수, 까닭 찾기용 한 줄 */
    load?: number; breaks: number; health: string;
  } | null>(null);
  const [picking, setPicking] = useState<Picking>(null);
  /** 설치된 효과 앱 목록 (null = 찾는 중) */
  const [auList, setAuList] = useState<AuInfo[] | null>(null);
  const [auOpening, setAuOpening] = useState(false);
  const [auNote, setAuNote] = useState<string | null>(null);

  const close = () => {
    setPicking(null);
    setAuNote(null);
    onClose();
  };
  // 미터는 이 창이 열려 있을 때만 받음 (0.05초마다 화면을 다시 그리지 않게)
  useEffect(() => {
    if (!visible || !active) return;
    const win = createMeterWindow();
    let clipUntil = 0;
    let health = '', healthAt = 0;
    return host.onMeter((m) => {
      win.push(m.peak, m.rms);
      if (m.clip) clipUntil = Date.now() + 1500;
      if (SOUND_DIAG && m.load !== undefined && Date.now() > healthAt) {
        health = soundHealth();
        healthAt = Date.now() + 1000;
      }
      setMeter({
        now: toDb(m.peak), peak: win.peakDb(), rms: win.rmsDb(),
        clip: Date.now() < clipUntil, channel: m.channel, channels: m.channels, auDead: !!m.auDead, overload: !!m.overload, howl: !!m.howl,
        load: m.load, breaks: m.breaks ?? 0, health,
      });
    });
  }, [visible, active, host]);
  const meter = active ? meterRaw : null;

  // 🔌 USB 직접 연결 (시험 중, 안드로이드만): 창이 열려 있는 동안 1초마다 상태를 봄
  const [usb, setUsb] = useState(usbDirect);
  const [usbBusy, setUsbBusy] = useState(false);
  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;
    const look = () => setUsb(usbDirect());
    look();
    const timer = setInterval(look, 1000);
    return () => clearInterval(timer);
  }, [visible]);
  const switchUsb = async (on: boolean) => {
    if (busy || usbBusy) return;
    setUsbBusy(true);
    try {
      await setUsbDirect(on);
    } catch {
      // 안 되면 원래 방식 그대로. 까닭은 아래 줄에 보임
    }
    setUsb(usbDirect());
    setUsbBusy(false);
  };

  // 내장 마이크 + 내장 스피커면 삐- 소리(하울링)가 나서 엔진이 소리를 막아 둠 → 까닭을 보여 줌
  const muted = active && speakerLoop(route);

  const start = async () => {
    const r = await turnOn();
    if (r === 'denied') notify(t('마이크 권한이 필요해요'), t(ON_MAC ? '시스템 설정 > 개인정보 보호 및 보안 > 마이크에서 이 앱을 허용해 주세요.' : '설정 > 앱 > 마이크에서 허용해 주세요.'));
    else if (r === 'error') notify(t('마이크를 켜지 못했어요'), t('다른 앱이 마이크를 쓰고 있지 않은지 확인해 주세요.'));
    return r === 'ok';
  };

  // turnOn: 보관함에서 새 파일을 골랐을 때는 소리도 켜고 '녹음할 때 Rig 소리로 녹음'도 켬
  // (사용자: NAM을 골랐는데 녹음은 쌩소리 → 기본값이 꺼져 있어서였음)
  // 고른 파일을 엔진에 끼우는 일은 rigHost가 알아서 함
  const change = (p: Partial<RigSettings>, turnOnToo = false) => {
    onChange({ ...rig, ...p, ...(turnOnToo ? { on: true } : {}) });
    if (turnOnToo && !active && !busy) start();
  };
  const setSlot = (slot: Slot, id: string | null, lite: boolean, turnOnToo = false) => change({ [slot === 0 ? 'namA' : 'namB']: { id, lite } }, turnOnToo);
  const setIr = (id: string | null, turnOnToo = false) => change({ irId: id }, turnOnToo);
  // ---------- 🔌 외부 이펙트 (AUv3)
  const setAu = (info: AuInfo | null) => {
    setAuNote(null);
    // 같은 이펙트를 다시 고름 = 멈춘 이펙트 앱 다시 켜기
    if (info && info.id === rig.au.id && active) host.reloadAu();
    change({ au: { ...rig.au, id: info?.id ?? null, name: info?.name ?? '', on: true } }, !!info);
  };
  const pickAu = async () => {
    setPicking({ kind: 'au' });
    setAuList(null);
    setAuList(await listAudioUnits().catch(() => []));
  };
  // 효과 앱 화면(노브): 소리가 꺼져 있으면 켜서, 들으면서 돌릴 수 있게
  const openAuView = async () => {
    if (auBusy || auOpening) return;
    setAuNote(null);
    if (!active && !(await start())) return;
    setAuOpening(true);
    const r = await host.showAuView().catch(() => ({ ok: false as const, reason: 'none' as const }));
    setAuOpening(false);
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
  const loopText = DESK ? t('내장 마이크와 내장 스피커를 같이 쓰면 삐- 소리(하울링)가 나서 내 소리를 꺼 뒀어요. 이어폰이나 오디오 인터페이스를 꽂으면 소리가 나요.')
    : t('폰 마이크로 받아서 폰 스피커로 내면 삐- 소리(하울링)가 나서 내 소리를 꺼 뒀어요. 이어폰이나 오디오 인터페이스를 꽂으면 바로 소리가 나요.');
  const builtInMic = !route || route.input.type === 'builtIn';
  const advice: MeterAdvice | null = meter ? meterAdvice(meter.peak, meter.rms) : null;
  const adviceText = (a: MeterAdvice) =>
    a === 'hot' ? (builtInMic ? t(DESK ? '너무 커요! 악기를 마이크에서 조금 멀리 두세요.' : '너무 커요! 악기에서 폰을 조금 멀리 두세요.') : t('너무 커요! 인터페이스의 게인(입력 크기)을 낮춰 주세요.'))
      : a === 'low' ? (builtInMic ? t(DESK ? '조금 작아요. 악기를 마이크에 조금 가까이 두세요.' : '조금 작아요. 폰을 악기에 조금 가까이 두세요.') : t('조금 작아요. 인터페이스의 게인을 올려 주세요.'))
      : a === 'silent' ? t('소리가 들어오지 않아요. 연주해 보세요.')
      : t('좋아요! 이 거리(크기)로 연주하세요.');
  const adviceColor = (a: MeterAdvice) => (a === 'hot' ? colors.red : a === 'ok' ? colors.green : colors.orange);

  const inputName = route
    ? route.input.type === 'builtIn' ? (WEB ? route.input.name || t('브라우저 마이크') : ON_MAC ? route.input.name : t('폰 내장 마이크'))
      : route.input.type === 'usb' ? t('오디오 인터페이스: {name}', { name: route.input.name })
      : route.input.type === 'none' ? t('입력 장치가 없어요')
      : route.input.name
    : WEB ? t('브라우저 마이크') : null;
  const outputName = route
    ? route.output.type === 'builtIn' || route.output.type === 'receiver' ? (DESK ? route.output.name : t('폰 스피커'))
      : route.output.type === 'usb' ? t('오디오 인터페이스: {name}', { name: route.output.name })
      : route.output.name || null
    : null;

  const channels = meter?.channels ?? route?.input.channels ?? 1;
  const channelOptions = [
    { id: CHANNEL_AUTO, label: t('자동') },
    ...(channels > 1 ? [{ id: CHANNEL_MIX, label: t('모두 섞기') }] : []),
    ...Array.from({ length: Math.min(channels, MAX_CHANNEL + 1) }, (_, i) => ({ id: i, label: channelLabel(i, route?.input.names?.[i], route?.input.name) })),
  ];
  const heard = heardChannels(channels, route?.input.auto);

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
        <View style={s.fileRow} accessible accessibilityLabel={`${slot === 0 ? 'A' : 'B'} · ${it ? it.name : t('비어 있어요')}`}>
          <CText bold style={s.file}>{slot === 0 ? 'A ·' : 'B ·'}</CText>
          {it && <AmpIcon size={20} />}
          <CText bold style={[s.file, s.fileName]} numberOfLines={2}>{it ? it.name : t('비어 있어요')}</CText>
        </View>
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
  const usbNote = usbBusy ? `⏳ ${t('연결을 바꾸는 중이에요. 몇 초 걸려요.')}`
    : usb?.state === 'back' ? `👉 ${t('원래 방식으로 돌아왔어요. 이 앱이나 다른 앱의 소리가 안 나면 케이블을 다시 꽂고, 그래도 안 나면 폰을 껐다 켜 주세요.')}`
    : !usb?.on ? null
    : usb.state === 'on' ? `✅ ${t('인터페이스와 직접 연결했어요.')}`
    : usb.state === 'ask' ? `👉 ${t('폰에 뜬 창에서 이 USB 기기를 쓰도록 허용해 주세요.')}`
    : usb.state === 'denied' ? t('USB 기기 사용이 허용되지 않아서 원래 방식으로 소리가 나요. 껐다 켜면 다시 물어봐요.')
    : usb.state === 'failed' ? t('이 인터페이스와는 직접 연결이 안 돼서 원래 방식으로 소리가 나요.')
    : null;
  const onOff = [{ id: 'on', label: t('켜기') }, { id: 'off', label: t('끄기') }] as const;
  const auText = auLoadText(report.au);

  const auPicker = (
    <View>
      <CButton small label={`← ${t('Rig로 돌아가기')}`} onPress={() => setPicking(null)} color={colors.card} style={{ alignSelf: 'flex-start' }} />
      <CText bold style={[s.file, { marginTop: 10 }]}>{t('외부 이펙트 불러오기')}</CText>
      {auList === null ? (
        <CText style={s.small}>{t('찾는 중…')}</CText>
      ) : auList.length === 0 ? (
        <CText style={s.small}>{t(ON_MAC
          ? '맥에서 쓸 수 있는 이펙트 앱을 찾지 못했어요. 맥에서는 App Store에서 맥에 설치할 수 있는 아이패드용 AUv3 이펙트 앱만 여기에 나와요. 설치한 뒤 한 번 열고, 이 목록을 다시 열어 주세요. 로직이나 개러지밴드에서 쓰는 맥용 플러그인(AU·VST)은 여기에 나오지 않아요. 대신 NAM·IR 파일과 기본 이펙터는 맥에서도 쓸 수 있어요.'
          : '설치된 이펙트 앱이 없어요. AUv3를 지원하는 앱(예: AmpliTube TONEX, TH-U)을 설치하고 한 번 열어 주세요.')}</CText>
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
      <CText style={s.intro}>{t('악기 소리를 앰프(NAM)·캐비닛(IR)·이펙터에 통과시켜 듣고 녹음해요. 마이크로 연주하는 악기는 이펙터만 써도 돼요.')}</CText>

      {/* ---------- 소리 켜기 (버튼 하나로. 예전의 '입력 켜기'·'내 소리 듣기'는 헷갈려서 합침) */}
      <View style={s.row}>
        <CButton label={active ? `🔊 ${t('소리 켜짐 (누르면 꺼져요)')}` : starting ? t('켜는 중…') : `▶ ${t('소리 켜기')}`}
          onPress={active ? turnOff : start} disabled={busy || starting} color={active ? colors.green : colors.yellow} />
      </View>
      <CText style={s.small}>{t('켜 두면 이 창을 닫아도, 다른 앱을 보는 동안에도 내 연주 소리가 계속 나요.')}</CText>
      {!WEB && <CText style={s.small}>{t('다른 앱을 보는 동안 30분 넘게 조용하면 배터리를 아끼려고 쉬어요. 이 앱으로 돌아오면 다시 나요.')}</CText>}
      {busy && <CText style={s.small}>{t('녹음 중에는 켜거나 끌 수 없어요.')}</CText>}
      {active && cut && (
        <>
          <CText style={s.warn} accessibilityLiveRegion="polite">⚠️ {t('다른 앱을 보는 동안 소리가 {n}초쯤 끊겼어요. 전화나 알람 때문일 수 있어요. 자꾸 그러면 이 화면을 캡처해서 문의하기로 보내 주세요.', { n: Math.round(cut.away - cut.heard) })}</CText>
          <CText style={s.small}>{`(${t('자세히')}: away ${Math.round(cut.away)}, heard ${Math.round(cut.heard)}, gap ${Math.round(cut.gap)}, ${cut.problem || 'no error'})`}</CText>
        </>
      )}
      {muted && <CText bold style={s.warn} accessibilityLiveRegion="polite">🎧 {loopText}</CText>}
      {meter?.howl && <CText bold style={s.warn} accessibilityLiveRegion="polite">🔇 {t('소리가 되돌아와 계속 커지는 것 같아서 내 소리를 껐어요. 음량을 낮추거나, 입력 채널을 {n}번으로 바꾸거나, 이어폰을 써 보세요. 소리를 껐다가 다시 켜면 다시 들려요.', { n: heard[0] + 1 })}</CText>}

      {/* ---------- 🎚 내 톤 */}
      <TonePanel busy={busy} notify={notify} onPicked={() => { if (!active && !busy) start(); }} />

      {/* ---------- 입력 */}
      <Label section>{`🎤 ${t('입력')}`}</Label>
      <CrayonBox color={colors.card} shadow={colors.inkSoft}>
        {inputName ? <CText bold style={s.file}>{inputName}</CText> : <CText style={s.small}>{t('켜면 입력 장치를 찾아요')}</CText>}
        {outputName && <CText style={s.small}>{`🔈 ${outputName}`}</CText>}
        {active && usb?.quiet && <CText bold style={s.warn} accessibilityLiveRegion="polite">🔈 {t('폰 볼륨이 {n}/{max}이라 소리가 거의 안 들릴 수 있어요. 폰의 볼륨 버튼으로 천천히 올려 주세요.', { n: usb.volume ?? 0, max: usb.volumeMax ?? 0 })}</CText>}
        <CText style={s.small}>{WEB ? t('입력·출력 장치는 ⚙️ 설정에서 바꿀 수 있어요.') : t(ON_MAC ? '맥에서는 시스템 설정 > 사운드에서 고른 입력·출력을 써요.' : '오디오 인터페이스를 꽂으면 입력·출력이 자동으로 인터페이스로 바뀌어요.')}</CText>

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

        {/* 까닭 찾기용 시험판에서만: 소리가 끊기거나 늦으면 이 두 줄을 캡처해서 봄 */}
        {SOUND_DIAG && meter?.load !== undefined && <CText style={s.small}>{t('소리 계산 {p}% · 끊김 {n}번', { p: Math.round(meter.load * 100), n: meter.breaks })}</CText>}
        {SOUND_DIAG && meter?.load !== undefined && !!meter.health && <CText style={s.small}>{`(${t('자세히')}: ${meter.health})`}</CText>}

        {meter?.clip && <CText bold style={s.warn} accessibilityLiveRegion="polite">🔴 {t('소리가 너무 커서 찢어질 수 있어요. 음량을 낮춰 주세요.')}</CText>}
      </CrayonBox>

      {usb && (usb.on || usb.present) && (
        <>
          <Label>{`🔌 ${t('USB 직접 연결 (시험 중)')}`}</Label>
          <OptionChips options={onOff} value={usb.on ? 'on' : 'off'} onChange={(v) => switchUsb(v === 'on')} label={t('USB 직접 연결 (시험 중)')} />
          <CText style={s.small}>{t('오디오 인터페이스와 소리를 바로 주고받아서 내 소리가 덜 늦게 들려요.')}</CText>
          <CText style={s.warn}>⚠️ {t('켜기 전에 인터페이스의 볼륨을 줄여 주세요. 켜 둔 동안 이 앱의 노래·메트로놈은 인터페이스로 같이 나오고, 다른 앱 소리는 안 나와요.')}</CText>
          {usb.on && usb.present && <CText bold={!active} style={active ? s.small : s.warn} accessibilityLiveRegion="polite">👉 {t('연습하는 동안 Rig 소리를 켜 두세요. 끄면 이 앱의 노래·메트로놈이 인터페이스로 안 나올 수 있어요.')}</CText>}
          {usb.on && <CText style={s.small}>{t('켜 둔 동안에는 폰의 볼륨 버튼이 안 들어요. 소리 크기는 인터페이스에서 맞춰 주세요.')}</CText>}
          {usbNote && <CText bold style={s.small} accessibilityLiveRegion="polite">{usbNote}</CText>}
          {(SOUND_DIAG || usb.state === 'failed') && !!usb.detail && <CText style={s.small}>{`(${t('자세히')}: ${usb.detail})`}</CText>}
        </>
      )}

      {!WEB && channels > 1 && (
        <>
          <Label>{t('입력 채널')}</Label>
          <OptionChips options={channelOptions} value={rig.channel} onChange={(channel) => onChange({ ...rig, channel })} label={t('입력 채널')} />
          {rig.channel === CHANNEL_AUTO && elsewhere !== null && (
            <CText bold style={s.warn} accessibilityLiveRegion="polite">👉 {t('{n}번 입력에서 소리가 나요. 악기를 거기에 꽂았으면 입력 채널을 {n}번으로 바꿔 주세요.', { n: elsewhere + 1 })}</CText>
          )}
          {rig.channel === CHANNEL_AUTO && heard.length < channels && (
            <CText style={s.small}>{t('자동은 {n}번 입력만 들어요. 다른 번호에 꽂았으면 그 번호를 골라 주세요.', { n: heard.map((c) => c + 1).join(', ') })}</CText>
          )}
          {((rig.channel === CHANNEL_MIX && channels > 2) || (rig.channel >= 0 && rig.channel < channels && !heard.includes(rig.channel))) && (
            <CText style={s.warn}>⚠️ {t('이 입력으로는 내 소리가 되돌아와서 큰 소리가 날 수 있어요. 소리가 이상하면 {n}번을 골라 주세요.', { n: heard[0] + 1 })}</CText>
          )}
          {rig.channel === CHANNEL_AUTO && meter && <CText style={s.small}>{t('지금 {n}번 채널을 쓰고 있어요', { n: meter.channel + 1 })}</CText>}
        </>
      )}
      <Label section>{t('입력 크기')}</Label>
      <OptionChips options={INPUT_STEPS.map((d) => ({ id: d, label: `${d > 0 ? '+' : ''}${d}dB` }))}
        value={rig.inputGainDb} onChange={(inputGainDb) => onChange({ ...rig, inputGainDb })} label={t('입력 크기')} />

      {/* ---------- NAM */}
      <Label section icon={<AmpIcon />}>{`NAM (${t('앰프')})`}</Label>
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
      <Label section>{`🔊 IR (${t('캐비닛')})`}</Label>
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

      {/* ---------- 🎛 이펙터 (앱에 들어 있는 것) */}
      {fxSupported() && <FxPanel fx={rig.fx} onChange={(fx, on) => change({ fx }, on)} />}

      {/* ---------- 🔌 외부 이펙트 (AUv3) */}
      {AU_SUPPORTED && (
        <>
          <Label section>{`🔌 ${t('외부 이펙트')} (AUv3)`}</Label>
          <CrayonBox color={colors.card} shadow={rig.au.id ? colors.green : colors.inkSoft}>
            <CText bold style={s.file} numberOfLines={2}>{rig.au.id ? `🔌 ${rig.au.name || rig.au.id}` : t('비어 있어요')}</CText>
            {auBusy && <CText style={s.small}>{t('이펙트 앱을 기다리는 중…')}</CText>}
            {auText && <CText style={s.warn}>⚠️ {auText}</CText>}
            {meter?.auDead && <CText bold style={s.warn} accessibilityLiveRegion="polite">⚠️ {t('이펙트 앱이 멈췄어요. 이펙트 없이 계속돼요. 다시 고르면 다시 켜져요.')}</CText>}
            {auSilent && !meter?.auDead && (
              <>
                <CText bold style={s.warn} accessibilityLiveRegion="polite">⚠️ {t('이 이펙트에서 소리가 나오지 않아요. 이펙트 앱을 따로 한 번 열어서 톤과 로그인을 확인하고, 앱을 완전히 끈 다음 여기서 다시 불러와 주세요.')}</CText>
                <CText style={s.small}>{`(${t('자세히')}: in ${Math.round(toDb(auSilent.input))} dB, out 0, error ${auSilent.error})`}</CText>
              </>
            )}
            {auNote && <CText style={s.small}>{auNote}</CText>}
            <View style={s.row}>
              <CButton small label={`🔌 ${t('외부 이펙트 불러오기')}`} onPress={pickAu} disabled={auBusy} color={colors.yellow} />
              {rig.au.id && <CButton small label={`🎛 ${t('화면 열기')}`} onPress={openAuView} disabled={busy || auBusy || auOpening || starting} color={colors.sky} />}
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
      <Label section>{t('음량')}</Label>
      <OptionChips options={LEVEL_STEPS.map((d) => ({ id: d, label: `${d > 0 ? '+' : ''}${d}dB` }))}
        value={rig.levelDb} onChange={(levelDb) => onChange({ ...rig, levelDb })} label={t('음량')} />

      <Label section>{`⏺ ${t('녹음할 때 Rig 소리로 녹음')}`}</Label>
      <OptionChips options={onOff} value={rig.on ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, on: v === 'on' })} label={t('녹음할 때 Rig 소리로 녹음')} />
      <CText style={s.small}>{t('끄면 효과를 거치지 않은 소리로 녹음돼요.')}</CText>
      {/* 소리를 켜 두면 녹음할 때도 늘 들리므로, 꺼져 있을 때만 물어봄 */}
      {rig.on && !active && (
        <>
          <Label>{`🎧 ${t('녹음할 때 내 소리 듣기')}`}</Label>
          <OptionChips options={onOff} value={rig.monitor ? 'on' : 'off'} onChange={(v) => onChange({ ...rig, monitor: v === 'on' })} label={t('녹음할 때 내 소리 듣기')} />
          <CText style={s.warn}>⚠️ {t('스피커로 들으면 삐- 소리(하울링)가 날 수 있어요. 꼭 이어폰을 끼고 켜세요.')}</CText>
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
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  fileName: { flexShrink: 1 },
  small: { fontSize: 15, color: colors.inkSoft, marginTop: 4 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  warn: { fontSize: 15, color: colors.red, marginTop: 4 },
  advice: { fontSize: 17, marginTop: 4 },
  meterBox: { height: 18, borderWidth: 2, borderColor: colors.ink, borderRadius: 9, overflow: 'hidden', marginTop: 10, backgroundColor: colors.paper },
  meterFill: { position: 'absolute', left: 0, top: 0, bottom: 0 },
  meterMark: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: colors.inkSoft },
});
