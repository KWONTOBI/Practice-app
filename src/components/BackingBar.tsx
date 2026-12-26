// 🎧 플레이어에 올려 둔 노래(백킹트랙) 설정: 재생 속도, 녹음과 같이 시작하기, 녹음에 같이 넣기, 녹음 속 노래 크기
import { useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { useAudioPlayerStatus } from 'expo-audio';
import { CButton, CrayonBox, CText, Label, OptionChips } from './crayon';
import { Knob } from './Knob';
import { RateRow } from './RateRow';
import { recordFrom } from '../player/backing';
import { setBackingSettings, useBackingSettings, useBackingSong, type BackingSong } from '../player/backingStore';
import { MIX_SUPPORTED } from '../player/mix';
import { fmtTime } from '../player/practice';
import { colors } from '../theme';
import { useI18n } from '../i18n/I18nProvider';

/** 노래를 같이 녹음하지 못하는 곳에서 보여 줄 까닭 */
export const NO_MIX = Platform.OS === 'web'
  ? '이 브라우저는 노래를 같이 녹음하지 못해요. 크롬이나 엣지에서 열어 주세요.'
  : '앱을 최신 버전으로 업데이트하면 노래도 같이 녹음할 수 있어요.';

// 노래가 나오는 동안 1초에 20번 바뀌는 값이라, 이 값을 쓰는 줄과 단추만 따로 다시 그림
const useStart = (song: BackingSong) => {
  const { playing, currentTime, duration } = useAudioPlayerStatus(song.player);
  return { playing, from: recordFrom(currentTime, duration, song.loopA) };
};
/** 녹음을 시작하면 노래가 어디부터 나오는지 */
function StartLine({ song }: { song: BackingSong }) {
  const { t } = useI18n();
  const { playing, from } = useStart(song);
  return (
    <CText style={s.note}>
      {playing ? t('노래가 나오고 있어요. 녹음하는 동안 끊기지 않고 이어져요.') : t('녹음을 시작하면 노래도 {time}부터 같이 시작해요.', { time: fmtTime(from) })}
    </CText>
  );
}
// 녹음 중에 사라지면 아래 '정지' 단추가 움직이니까, 못 누를 때도 자리는 그대로 둠
function RewindButton({ song }: { song: BackingSong }) {
  const { t } = useI18n();
  const { playing, from } = useStart(song);
  return (
    <CButton small label={`⏮ ${t('처음부터')}`} color={colors.card} disabled={playing || from < 0.5}
      onPress={() => { song.player.seekTo(0, 0, 0).catch(() => {}); }} />
  );
}

export function BackingBar() {
  const { t, tx } = useI18n();
  const song = useBackingSong();
  const value = useBackingSettings();
  const [open, setOpen] = useState(false);
  if (!song) return null; // 노래를 안 올려 두면 자리를 차지하지 않게
  const set = (p: Partial<typeof value>) => setBackingSettings({ ...value, ...p });
  return (
    <CrayonBox color={colors.card} shadow={colors.pink} shape={2} style={{ marginBottom: 18 }}>
      <CText bold style={{ fontSize: 20 }}>🎧 {t('백킹트랙도 같이 녹음')}</CText>
      <CText style={s.name} numberOfLines={1}>🎵 {song.name}</CText>
      {!MIX_SUPPORTED ? <CText style={s.note}>{tx(NO_MIX)} {t('노래와 같이 녹음할 때는 메트로놈 없이 바로 시작해요.')}</CText> : (
        <>
          <RateRow rate={song.rate} setRate={song.setRate} />
          {value.auto ? <StartLine song={song} />
            : value.on && <CText style={s.note}>{t('플레이어에서 노래를 틀어 놓고 녹음하면 녹음에 노래도 같이 들어가요.')}</CText>}
          {!value.on && <CText style={s.note}>{t('"녹음에 같이 넣기"가 꺼져 있어서, 노래는 들리기만 하고 녹음에는 연주만 담겨요.')}</CText>}
          {/* 노래가 나오기 시작해도 글이 안 바뀌게: 줄 수가 달라지면 아래 '정지' 단추가 움직임 */}
          <CText style={s.note}>
            {t('노래와 같이 녹음할 때는 메트로놈 없이 바로 시작해요.')}{value.auto ? ` ${t('메트로놈으로 녹음하려면 "같이 시작"을 끄세요.')}` : ''}
          </CText>
          {open && (
            <View style={{ marginTop: 6 }}>
              <Label>{t('녹음에 같이 넣기')}</Label>
              <OptionChips options={[{ id: 'on', label: t('켜기') }, { id: 'off', label: t('끄기') }] as const} value={value.on ? 'on' : 'off'}
                onChange={(v) => set({ on: v === 'on' })} label={t('녹음에 같이 넣기')} />
              <CText style={s.note}>{t('이어폰을 끼고 녹음하는 게 가장 깨끗해요. 기기 스피커로 틀면 마이크가 노래를 이미 듣고 있어서 따로 넣지 않아요.')}</CText>
              {value.on && <CText style={s.note}>{t('블루투스 이어폰은 노래가 늦게 들려서 박자가 어긋날 수 있어요. 유선 이어폰이 좋아요.')}</CText>}
              {value.on && (
                <View style={s.knob}>
                  <Knob label={`🎵 ${t('녹음 속 노래 크기')}`} value={value.level} onChange={(level) => set({ level })} color={colors.green} />
                </View>
              )}
            </View>
          )}
          <View style={s.buttons}>
            <CButton small label={value.auto ? `▶️ ${t('같이 시작 켜짐')}` : `▶️ ${t('같이 시작 꺼짐')}`} color={value.auto ? colors.green : colors.card} onPress={() => set({ auto: !value.auto })} />
            {value.auto && song.loopA === null && <RewindButton song={song} />}
            <CButton small label={open ? `▲ ${t('접기')}` : `⚙️ ${t('녹음 속 노래 크기')}`} color={colors.card} onPress={() => setOpen(!open)} />
          </View>
        </>
      )}
    </CrayonBox>
  );
}

const s = StyleSheet.create({
  name: { fontSize: 17, marginTop: 4 },
  note: { fontSize: 15, color: colors.inkSoft, marginTop: 4, marginBottom: 2 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
  knob: { alignItems: 'center', marginTop: 10 },
});
