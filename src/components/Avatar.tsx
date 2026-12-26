// 닉네임 옆 동그란 그림: 이모지 또는 사진. 없으면 👤
// 화면 읽어주기(VoiceOver)는 건너뜀: 바로 옆에 닉네임이 있어서 그림까지 읽으면 헷갈림
import { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useAvatars } from '../avatar/AvatarProvider';
import type { Shown } from '../avatar/avatar';
import { useI18n } from '../i18n/I18nProvider';
import { avatarErrorMessage } from '../sharing/errors';
import type { ReportReason } from '../sharing/rules';
import { colors } from '../theme';
import { CText } from './crayon';
import type { Notify } from './SharingGate';

export function AvatarPic({ shown, size }: { shown: Shown | null; size: number }) {
  const [broken, setBroken] = useState<string | null>(null); // 못 불러온 사진 주소 (지워졌거나 인터넷이 끊김)
  const uri = shown && 'uri' in shown && shown.uri !== broken ? shown.uri : null;
  const round = { width: size, height: size, borderRadius: size / 2 };
  return (
    <View aria-hidden style={[s.pic, round, (uri || (shown && 'emoji' in shown)) && s.filled]}>
      {uri ? <Image source={{ uri }} style={round} resizeMode="cover" onError={() => setBroken(uri)} />
        // 이모지는 글자라서 줄 높이를 동그라미에 맞춰야 가운데 옴
        : <CText style={{ fontSize: size * 0.62, lineHeight: size * 0.86, textAlign: 'center' }} allowFontScaling={false}>
          {shown && 'emoji' in shown ? shown.emoji : '👤'}
        </CText>}
    </View>
  );
}

/** 어떤 사람의 그림. 화면에 나오면 알아서 서버에 물어봄 (나 자신이면 이 기기 것) */
export function UserAvatar({ userId, size }: { userId: string; size: number }) {
  const { shownFor, want, round } = useAvatars();
  useEffect(() => { want(userId); }, [userId, want, round]);
  return <AvatarPic shown={shownFor(userId)} size={size} />;
}

/** 다른 사람의 이모지·사진 신고 (응원·친구·팀 화면이 같이 씀). 성공하면 true */
export function useAvatarReport(notify: Notify) {
  const { t } = useI18n();
  const { report } = useAvatars();
  return async (userId: string, reason: ReportReason): Promise<boolean> => {
    try {
      await report(userId, reason);
      notify(t('신고했어요. 운영자가 24시간 안에 확인할게요. 이 이모지·사진은 이제 안 보여요.'));
      return true;
    } catch (e) {
      notify(t(avatarErrorMessage(e, 'other')));
      return false;
    }
  };
}

const s = StyleSheet.create({
  pic: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  filled: { backgroundColor: colors.card },
});
