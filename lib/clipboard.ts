/** Copy text to the phone's clipboard (native, no extra library). Falls back to the share sheet. */
import { Share } from "react-native";

import { nativeAlarm } from "./alarm-native";

export async function copyText(text: string): Promise<boolean> {
  try {
    const m = nativeAlarm() as unknown as { copyText?: (t: string) => boolean } | null;
    if (m?.copyText) return Boolean(m.copyText(text));
  } catch {
    /* use the fallback */
  }
  try {
    await Share.share({ message: text });
    return false;
  } catch {
    return false;
  }
}
