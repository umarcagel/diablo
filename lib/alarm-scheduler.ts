/**
 * Real scheduler on top of expo-notifications. The module is loaded lazily so
 * Node tests (which never call it) don't need React Native.
 *
 * One-off alarms ring at the exact time, then nudge again at +1, +2, +3 and +5
 * minutes until dismissed. Repeating alarms use the system's daily/weekly triggers.
 */
import type { AlarmItem } from "../shared/alarms";
import { describeAlarm, formatTime, nextRepeatTime } from "../shared/alarms";
import type { Scheduler } from "./alarm-store";
import { NATIVE_PREFIX, nativeAlarm, nativeScheduler } from "./alarm-native";

export const ALARM_CHANNEL = "diablo-alarm";

function N(): any {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require("expo-notifications");
}

export async function ensureAlarmChannel(): Promise<void> {
  const Notifications = N();
  await Notifications.setNotificationChannelAsync(ALARM_CHANNEL, {
    name: "Diablo alarms",
    importance: Notifications.AndroidImportance.MAX,
    sound: "default",
    vibrationPattern: [0, 600, 300, 600, 300, 900],
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    bypassDnd: true,
    audioAttributes: {
      usage: Notifications.AndroidAudioUsage.ALARM,
      contentType: Notifications.AndroidAudioContentType.SONIFICATION,
    },
  });
}

export async function ensureAlarmPermission(): Promise<boolean> {
  const Notifications = N();
  const cur = await Notifications.getPermissionsAsync();
  if (cur.granted) return true;
  const req = await Notifications.requestPermissionsAsync();
  return Boolean(req.granted);
}

function content(alarm: AlarmItem, nudge: number) {
  const time = formatTime(alarm.hour, alarm.minute);
  return {
    title: alarm.label ? `Diablo · ${alarm.label}` : "Diablo alarm",
    body: nudge === 0 ? `It's ${time}. Tap to wake me up and hear what I have to say.` : `Still ringing (${time}). Tap to answer me.`,
    sound: "default",
    priority: "max",
    sticky: true,
    data: { alarmId: alarm.id, nudge },
  };
}

export const notificationScheduler: Scheduler = {
  async schedule(alarm) {
    const Notifications = N();
    if (!(await ensureAlarmPermission())) throw new Error("notification permission was not granted");
    await ensureAlarmChannel();
    const T = Notifications.SchedulableTriggerInputTypes;
    const ids: string[] = [];
    if (alarm.repeat === "none") {
      const base = new Date(alarm.at!).getTime();
      for (const [i, offsetMin] of [0, 1, 2, 3, 5].entries()) {
        ids.push(
          await Notifications.scheduleNotificationAsync({
            content: content(alarm, i),
            trigger: { type: T.DATE, date: new Date(base + offsetMin * 60_000), channelId: ALARM_CHANNEL },
          }),
        );
      }
    } else if (alarm.repeat === "daily") {
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: content(alarm, 0),
          trigger: { type: T.DAILY, hour: alarm.hour, minute: alarm.minute, channelId: ALARM_CHANNEL },
        }),
      );
    } else if (alarm.repeat.startsWith("monthly-")) {
      // One notification for the next date; it is set again when the app next opens or the alarm is re-armed.
      ids.push(
        await Notifications.scheduleNotificationAsync({
          content: content(alarm, 0),
          trigger: { type: T.DATE, date: nextRepeatTime(alarm.hour, alarm.minute, alarm.repeat, new Date()), channelId: ALARM_CHANNEL },
        }),
      );
    } else {
      for (const weekday of [2, 3, 4, 5, 6]) {
        // expo weekdays: 1 = Sunday ... 7 = Saturday
        ids.push(
          await Notifications.scheduleNotificationAsync({
            content: content(alarm, 0),
            trigger: { type: T.WEEKLY, weekday, hour: alarm.hour, minute: alarm.minute, channelId: ALARM_CHANNEL },
          }),
        );
      }
    }
    return ids;
  },
  async cancel(ids) {
    const Notifications = N();
    for (const id of ids) await Notifications.cancelScheduledNotificationAsync(id).catch(() => undefined);
  },
};

/** Uses the native lock-screen alarm when this build has it; otherwise plain notifications. */
export const alarmScheduler: Scheduler = {
  schedule: (alarm) => (nativeAlarm() ? nativeScheduler.schedule(alarm) : notificationScheduler.schedule(alarm)),
  async cancel(ids) {
    const native = ids.filter((i) => i.startsWith(NATIVE_PREFIX));
    const other = ids.filter((i) => !i.startsWith(NATIVE_PREFIX));
    if (native.length) await nativeScheduler.cancel(native);
    if (other.length) await notificationScheduler.cancel(other);
  },
};

/** Cancel the follow-up nudges of a one-off alarm (after the user answered it). */
export async function silenceAlarm(alarm: AlarmItem): Promise<void> {
  nativeAlarm()?.stopRinging();
  const Notifications = N();
  // A repeating alarm keeps its schedule; only one-off nudges are cancelled.
  if (alarm.repeat === "none") await alarmScheduler.cancel(alarm.notificationIds);
  await Notifications.dismissAllNotificationsAsync().catch(() => undefined);
}

export { describeAlarm };
