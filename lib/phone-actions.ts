/**
 * Phone actions: call, text, open an app, navigate. Everything goes through the user's own confirmation
 * and Android's own screens: Diablo AI opens the dialer or the message composer with the details filled in,
 * and the user taps the final button. Contacts are looked up on the phone and never sent to an AI provider.
 */
import { Linking, PermissionsAndroid, Platform } from "react-native";

import { nativeAlarm } from "./alarm-native";
import { pickContact } from "./phone-actions-pure";

type Native = {
  findContacts?(q: string): string;
  findApps?(q: string): string;
  launchApp?(pkg: string): boolean;
};
const native = (): Native | null => nativeAlarm() as unknown as Native | null;

export type Resolved = { ok: true; label: string; number: string } | { ok: false; error: string };

const looksLikeNumber = (s: string) => /^[+\d][\d\s().-]{4,}$/.test(s.trim());
const cleanNumber = (s: string) => s.replace(/[^\d+]/g, "");

async function contactsAllowed(): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  try {
    const have = await PermissionsAndroid.check(PermissionsAndroid.PERMISSIONS.READ_CONTACTS);
    if (have) return true;
    const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS, {
      title: "Look up contacts",
      message: "Diablo AI looks up a contact's number on your phone so it can open the dialer or a text for you. Contacts are never sent to an AI service.",
      buttonPositive: "Allow",
      buttonNegative: "Not now",
    });
    return r === PermissionsAndroid.RESULTS.GRANTED;
  } catch {
    return false;
  }
}

export async function resolveRecipient(to: string): Promise<Resolved> {
  const t = to.trim();
  if (!t) return { ok: false, error: "Who should I contact?" };
  if (looksLikeNumber(t)) return { ok: true, label: t, number: cleanNumber(t) };
  const n = native();
  if (!n?.findContacts) return { ok: false, error: "This version can't look up contacts. Say the phone number instead." };
  if (!(await contactsAllowed())) return { ok: false, error: "I need permission to read your contacts to find that name. You can also say the phone number." };
  let list: Array<{ name: string; number: string; type: number }> = [];
  try {
    list = JSON.parse(n.findContacts(t)) as typeof list;
  } catch {
    list = [];
  }
  const best = pickContact(list, t);
  if (!best || !best.number) return { ok: false, error: `I couldn't find “${t}” in your contacts.` };
  return { ok: true, label: best.name, number: best.number };
}

export async function openDialer(number: string): Promise<void> {
  await Linking.openURL(`tel:${cleanNumber(number)}`);
}

export async function openMessage(number: string, body: string): Promise<void> {
  await Linking.openURL(`sms:${cleanNumber(number)}?body=${encodeURIComponent(body)}`);
}

export async function openMaps(place: string): Promise<void> {
  await Linking.openURL(`geo:0,0?q=${encodeURIComponent(place)}`);
}

export async function findApp(name: string): Promise<{ label: string; pkg: string } | null> {
  const n = native();
  if (!n?.findApps) return null;
  try {
    const list = JSON.parse(n.findApps(name)) as Array<{ label: string; pkg: string }>;
    const q = name.trim().toLowerCase();
    return list.sort((a, b) => Number(b.label.toLowerCase() === q) - Number(a.label.toLowerCase() === q) || a.label.length - b.label.length)[0] ?? null;
  } catch {
    return null;
  }
}

export function launchApp(pkg: string): boolean {
  try {
    return Boolean(native()?.launchApp?.(pkg));
  } catch {
    return false;
  }
}
