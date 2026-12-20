// ⏰ 연습 알림: 폰 안에서만 예약하는 알림 (서버·푸시 없음). 웹은 지원 안 함.
// 앞으로 14일치를 날짜별로 예약해 두고, 목표·연습 기록이 바뀔 때마다 다시 예약함.
// → 오늘 이미 연습했으면 오늘 알림은 빠지고, 오늘 선언한 목표가 남아 있으면 그 개수를 알려 줌.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { reminderPlan, type Reminder } from './practice';
import type { Translate } from './i18n/fill';

export const REMINDERS_SUPPORTED = Platform.OS !== 'web';
const CHANNEL = 'practice-reminder';
const DAYS = 14;

if (REMINDERS_SUPPORTED) {
  // 앱을 보고 있을 때 알림이 와도 위에 띄움
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
}

/** 알림 권한 묻기. 허락하면 true */
export async function askReminderPermission(): Promise<boolean> {
  if (!REMINDERS_SUPPORTED) return false;
  try {
    const now = await Notifications.getPermissionsAsync();
    if (now.granted) return true;
    const req = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true, allowBadge: false } });
    return req.granted;
  } catch {
    return false;
  }
}

/** 예약을 모두 지우고 새로 예약 */
export async function syncReminders(rem: Reminder, practicedToday: boolean, openToday: number, t: Translate): Promise<void> {
  if (!REMINDERS_SUPPORTED) return;
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
    if (!rem.on) return;
    if (!(await Notifications.getPermissionsAsync()).granted) return;
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync(CHANNEL, { name: t('연습 알림'), importance: 5 as Notifications.AndroidImportance /* DEFAULT (코드 검사기가 enum을 못 찾아 숫자로) */ });
    }
    for (const r of reminderPlan(rem, new Date(), practicedToday, openToday, DAYS)) {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Practice and peace',
          body: r.kind === 'open'
            ? t('오늘 선언한 목표 {n}개가 기다리고 있어요 🎸', { n: openToday })
            : t('오늘은 무엇을 연습할까요? 목표를 선언하고 연속 기록을 이어 가요 🔥'),
        },
        trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: r.at, ...(Platform.OS === 'android' ? { channelId: CHANNEL } : {}) },
      });
    }
  } catch {
    // 알림 예약에 실패해도 앱 사용에는 지장 없음
  }
}
