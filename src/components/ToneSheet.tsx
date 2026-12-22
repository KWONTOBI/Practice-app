// 🎛 톤 창: IR 파일 고르기 → 섞는 양·음량 → 🎧 들어보기 → 녹음에 입히기 (웹·윈도우: live.web.ts, 아이폰·아이패드: live.ts 네이티브 모듈)
import { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { Sheet } from './Sheet';
import { CButton, CrayonBox, CText, Label, OptionChips } from './crayon';
import { clearIrFile, saveIrFile, startPreview, type Preview } from '../tone/live';
import { LEVEL_STEPS, MAX_IR_SECONDS, MIX_STEPS, type ToneSettings } from '../tone/tone';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';
import { useDialog } from '../dialog';

export function ToneSheet({ visible, onClose, tone, onChange, busy }: {
  visible: boolean; onClose: () => void; tone: ToneSettings; onChange: (t: ToneSettings) => void;
  /** 녹음·카운트인 중이면 들어보기를 막음 (마이크를 둘이 같이 쓰지 않게) */
  busy: boolean;
}) {
  const { t } = useI18n();
  // 알림창은 이 창 안에 띄워야 창 뒤에 가려지지 않음
  const { showDialog: notify, dialogView } = useDialog();
  const preview = useRef<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [irMs, setIrMs] = useState<number | null>(null);
  // 들어보는 중 소리가 너무 크면 잠깐(1.5초) 경고 표시
  const [loud, setLoud] = useState(false);
  const loudTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onClip = () => {
    setLoud(true);
    if (loudTimer.current) clearTimeout(loudTimer.current);
    loudTimer.current = setTimeout(() => setLoud(false), 1500);
  };

  const stopPreview = () => {
    preview.current?.stop();
    preview.current = null;
    setPreviewing(false);
  };
  // 창을 닫거나 녹음을 시작하면 들어보기 끄기 (마이크만 끄고, 화면 표시는 아래 live로 계산)
  useEffect(() => {
    if (visible && !busy) return;
    preview.current?.stop();
    preview.current = null;
  }, [visible, busy]);
  const live = previewing && visible && !busy;
  useEffect(() => () => {
    preview.current?.stop();
    if (loudTimer.current) clearTimeout(loudTimer.current);
  }, []);
  // 들어보는 중에 섞는 양·음량을 바꾸면 바로 반영
  useEffect(() => { preview.current?.set(tone); }, [tone]);

  const pick = async () => {
    const res = await DocumentPicker.getDocumentAsync({ type: ['audio/wav', 'audio/x-wav', 'audio/wave', '.wav'], copyToCacheDirectory: true });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    stopPreview();
    const r = await saveIrFile(a.uri, a.name).catch(() => ({ ok: false as const, reason: 'notAudio' as const }));
    if (!r.ok) {
      const why = r.reason === 'tooLong' ? t('{n}초보다 짧은 파일을 골라 주세요.', { n: MAX_IR_SECONDS })
        : r.reason === 'silent' ? t('소리가 없는 파일이에요.') : t('WAV 파일인지 확인해 주세요.');
      return notify(t('IR 파일을 열지 못했어요'), why);
    }
    setIrMs(r.ms);
    onChange({ ...tone, irName: r.name, on: true });
  };

  const remove = async () => {
    stopPreview();
    await clearIrFile().catch(() => {});
    setIrMs(null);
    onChange({ ...tone, irName: null, on: false });
  };

  const togglePreview = async () => {
    if (live) return stopPreview();
    stopPreview();
    try {
      preview.current = await startPreview(tone, onClip);
      setPreviewing(true);
    } catch {
      notify(t('마이크 권한이 필요해요'), t('설정 > 앱 > 마이크에서 허용해 주세요.'));
    }
  };

  const hasIr = !!tone.irName;
  return (
    <Sheet visible={visible} onClose={onClose} title={`🎛 ${t('톤')}`} overlay={dialogView}>
      <CText style={s.intro}>{t('녹음할 때 앰프 캐비닛·공간 울림(IR 파일)을 입혀요.')}</CText>

      <CrayonBox color={colors.card} shadow={hasIr ? colors.green : colors.inkSoft} style={{ marginTop: 10 }}>
        <CText bold style={s.file} numberOfLines={2}>
          {hasIr ? `📄 ${t('IR 파일: {name}', { name: tone.irName ?? '' })}${irMs !== null ? ` · ${irMs}ms` : ''}` : t('IR 파일이 아직 없어요')}
        </CText>
        <View style={s.row}>
          <CButton small label={`📂 ${t('IR 파일 고르기')}`} onPress={pick} color={colors.yellow} />
          {hasIr && <CButton small label={t('IR 지우기')} onPress={remove} color={colors.card} />}
        </View>
      </CrayonBox>

      {hasIr && (
        <View style={{ marginTop: 12 }}>
          <Label>{t('녹음에 톤 입히기')}</Label>
          <OptionChips options={[{ id: 'on', label: `🎛 ${t('켜기')}` }, { id: 'off', label: t('끄기') }] as const}
            value={tone.on ? 'on' : 'off'} onChange={(v) => onChange({ ...tone, on: v === 'on' })} label={t('녹음에 톤 입히기')} />
          <Label>{t('섞는 양')}</Label>
          <OptionChips options={MIX_STEPS.map((m) => ({ id: m, label: `${Math.round(m * 100)}%` }))}
            value={tone.mix} onChange={(mix) => onChange({ ...tone, mix })} label={t('섞는 양')} />
          <Label>{t('음량')}</Label>
          <OptionChips options={LEVEL_STEPS.map((d) => ({ id: d, label: `${d > 0 ? '+' : ''}${d}dB` }))}
            value={tone.levelDb} onChange={(levelDb) => onChange({ ...tone, levelDb })} label={t('음량')} />

          <CButton label={live ? `■ ${t('멈춤')}` : `🎧 ${t('들어보기')}`} onPress={togglePreview} disabled={busy}
            color={live ? colors.red : colors.sky} style={{ marginTop: 6 }} />
          {live && loud && <CText bold style={s.warn} accessibilityLiveRegion="polite">🔴 {t('소리가 너무 커서 찢어질 수 있어요. 음량을 낮춰 주세요.')}</CText>}

          <Label>{`🎧 ${t('녹음할 때 내 소리 듣기')}`}</Label>
          <OptionChips options={[{ id: 'on', label: t('켜기') }, { id: 'off', label: t('끄기') }] as const}
            value={tone.monitor ? 'on' : 'off'} onChange={(v) => onChange({ ...tone, monitor: v === 'on' })} label={t('녹음할 때 내 소리 듣기')} />
          <CText style={s.warn}>⚠️ {t('스피커로 들으면 삐- 소리(하울링)가 날 수 있어요. 꼭 이어폰을 끼고 켜세요.')}</CText>
          <CText style={s.note}>{Platform.OS === 'web' ? t('브라우저에서는 내 소리가 조금 늦게 들릴 수 있어요.') : t('블루투스 이어폰은 내 소리가 늦게 들려요. 유선 이어폰이 좋아요.')}</CText>
        </View>
      )}

      <CText style={s.note}>{t('IR 파일(.wav)은 앰프·캐비닛 회사나 IR 공유 사이트에서 받을 수 있어요. 쓸 권리가 있는 파일만 써 주세요.')}</CText>
    </Sheet>
  );
}

const s = StyleSheet.create({
  intro: { fontSize: 18, marginTop: 4 },
  file: { fontSize: 17, marginBottom: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  warn: { fontSize: 15, color: colors.red, marginTop: 2 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 10 },
});
