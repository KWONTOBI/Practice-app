// ⚙️ 설정 안의 '소리 장치' 칸: 입력(마이크·오디오 인터페이스)과 출력(스피커·이어폰)을 여기 한곳에서만 고름
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CButton, CrayonBox, CText, Label, OptionChips } from './crayon';
import { cleanName, type AudioDevice } from '../audio/inputChoice';
import { AUTO, useDevices } from '../audio/useDevices';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

export function DeviceBox() {
  const { t } = useI18n();
  const d = useDevices();
  const [denied, setDenied] = useState(false);
  const chips = (list: AudioDevice[]) => [{ id: AUTO, label: t('자동') }, ...list.map((x) => ({ id: x.id, label: cleanName(x.name) }))];
  return (
    <CrayonBox color={colors.card} shadow={colors.sky} shape={2}>
      <CText bold style={s.h2} accessibilityRole="header">🔌 {t('소리 장치')}</CText>
      {!d ? <CText style={s.note}>{t('오디오 인터페이스를 꽂으면 입력·출력이 자동으로 인터페이스로 바뀌어요.')}</CText>
        : d.inputs.length === 0 ? (
          <>
            <CText style={s.note}>{t('마이크를 한 번 허락해야 장치 이름이 보여요.')}</CText>
            <CButton label={`🔍 ${t('장치 찾기')}`} color={colors.green} style={{ marginTop: 10 }}
              onPress={async () => setDenied(!(await d.find()))} />
            {denied && <CText style={s.note}>⚠️ {t('마이크 권한이 필요해요')}</CText>}
          </>
        ) : (
          <>
            <Label>{`🎤 ${t('입력 장치')}`}</Label>
            <OptionChips options={chips(d.inputs)} value={d.input} onChange={d.chooseInput} label={t('입력 장치')} wrap />
            <CText style={s.note}>{t('자동은 오디오 인터페이스를 먼저 골라요. 고른 장치를 튜너·Rig·녹음이 같이 써요.')}</CText>
            <View style={{ marginTop: 12 }}>
              <Label>{`🔈 ${t('출력 장치')}`}</Label>
              {d.outputs && <OptionChips options={chips(d.outputs)} value={d.output} onChange={d.chooseOutput} label={t('출력 장치')} wrap />}
              <CText style={s.note}>{d.outputs ? t('자동은 컴퓨터 소리 설정을 따라가요.') : t('이 브라우저에서는 출력 장치를 고를 수 없어요. 컴퓨터 소리 설정에서 바꿔 주세요.')}</CText>
            </View>
          </>
        )}
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  h2: { fontSize: 23, marginBottom: 8 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 6, lineHeight: 19 },
});
