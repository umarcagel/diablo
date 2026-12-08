/** The phone's contacts, text messages and call history, read fresh each time and never copied or uploaded (modules/diablo-people). */
import { Linking, PermissionsAndroid, Platform } from "react-native";

import { createText } from "./files-api";
import { makeLookup, parseArchive, parseCalls, parseContacts, parseMessages, toArchiveJson, toCsv, toReadableText, toVcf, type Call, type Contact, type Lookup, type Sms } from "../shared/people";

type Native = {
  contacts(): Promise<string>;
  messages(address: string, limit: number, offset: number): Promise<string>;
  calls(limit: number): Promise<string>;
  sendSms(number: string, text: string): string;
};
export function nativePeople(): Native | null {
  try {
    return (globalThis as unknown as { expo?: { modules?: { DiabloPeople?: Native } } }).expo?.modules?.DiabloPeople ?? null;
  } catch {
    return null;
  }
}

/** Messages and call history need permissions that Google Play Protect blocks on sideloaded apps, so they are off in this build. */
export const MESSAGES_AVAILABLE = false;

export type Kind = "contacts" | "sms" | "calls";
const PERM = { contacts: "android.permission.READ_CONTACTS", sms: "android.permission.READ_SMS", calls: "android.permission.READ_CALL_LOG" } as const;
const WHY: Record<Kind, string> = {
  contacts: "Diablo shows and searches the contacts on your phone. They stay on the phone.",
  sms: "Diablo shows and searches your text messages. They stay on the phone and are only sent to an AI when you ask a question about them.",
  calls: "Diablo shows your call history so you can ask who called. It stays on the phone.",
};

export const hasPeopleModule = (): boolean => Platform.OS === "android" && !!nativePeople();

export async function allowed(kind: Kind): Promise<boolean> {
  if (Platform.OS !== "android") return false;
  try {
    return await PermissionsAndroid.check(PERM[kind] as never);
  } catch {
    return false;
  }
}

/** Asks for the permission. If Android will not show the prompt (sideloaded apps on Android 13+), the person is sent to the app's settings. */
export async function ask(kind: Kind): Promise<{ ok: boolean; blocked: boolean }> {
  if (await allowed(kind)) return { ok: true, blocked: false };
  try {
    const r = await PermissionsAndroid.request(PERM[kind] as never, { title: kind === "sms" ? "Read your messages" : kind === "calls" ? "Read your call history" : "Read your contacts", message: WHY[kind], buttonPositive: "Allow", buttonNegative: "Not now" });
    if (r === PermissionsAndroid.RESULTS.GRANTED) return { ok: true, blocked: false };
    return { ok: false, blocked: true };
  } catch {
    return { ok: false, blocked: true };
  }
}
export const openAppSettings = (): void => void Linking.openSettings();

export const BLOCKED_HELP = "Android is not allowing this yet. Open Diablo's app settings, tap ⋮ at the top right and choose “Allow restricted settings”, then open Permissions and allow it.";

export async function loadContacts(): Promise<Contact[]> {
  const n = nativePeople();
  if (!n || !(await allowed("contacts"))) return [];
  return parseContacts(await n.contacts());
}
export async function loadMessages(limit = 0): Promise<Sms[]> {
  const n = nativePeople();
  if (!n || !(await allowed("sms"))) return [];
  return parseMessages(await n.messages("", limit, 0));
}
export async function loadCalls(limit = 500): Promise<Call[]> {
  const n = nativePeople();
  if (!n || !(await allowed("calls"))) return [];
  return parseCalls(await n.calls(limit));
}
export async function loadLookup(): Promise<Lookup> {
  return makeLookup(await loadContacts());
}

export async function sendText(number: string, text: string): Promise<{ ok: boolean; error?: string }> {
  const n = nativePeople();
  if (!n) return { ok: false, error: "This version cannot send texts." };
  try {
    const have = await PermissionsAndroid.check("android.permission.SEND_SMS" as never);
    if (!have) {
      const r = await PermissionsAndroid.request("android.permission.SEND_SMS" as never, { title: "Send texts", message: "Diablo sends a text only after you approve the exact message.", buttonPositive: "Allow", buttonNegative: "Not now" });
      if (r !== PermissionsAndroid.RESULTS.GRANTED) return { ok: false, error: `Sending texts is not allowed. ${BLOCKED_HELP}` };
    }
  } catch {
    return { ok: false, error: "Could not ask for permission to send texts." };
  }
  const r = n.sendSms(number, text);
  return r === "ok" ? { ok: true } : { ok: false, error: r.replace(/^error:\s*/, "") };
}

const stampName = () => new Date().toISOString().slice(0, 10);
export type ExportResult = { ok: boolean; text: string };
const save = (name: string, body: string, label: string): ExportResult => {
  const r = createText("Download", name, body);
  return r.ok ? { ok: true, text: `${label} saved in your Download folder as ${name}.` } : { ok: false, text: "Could not save the file. Check that Diablo can use your files." };
};

export async function exportContacts(): Promise<ExportResult> {
  const list = await loadContacts();
  if (!list.length) return { ok: false, text: "No contacts to save." };
  return save(`diablo-contacts-${stampName()}.vcf`, toVcf(list), `${list.length} contacts`);
}
/** Writes the readable text copy and the file Diablo can open again on another phone. */
export async function exportMessages(): Promise<ExportResult> {
  const [msgs, look] = await Promise.all([loadMessages(), loadLookup()]);
  if (!msgs.length) return { ok: false, text: "No messages to save." };
  const a = save(`diablo-messages-${stampName()}.json`, toArchiveJson(msgs), "Backup");
  const b = save(`diablo-messages-${stampName()}.txt`, toReadableText(msgs, look), "Readable copy");
  const c = save(`diablo-messages-${stampName()}.csv`, toCsv(msgs, look), "Spreadsheet copy");
  return { ok: a.ok, text: a.ok ? `${msgs.length} messages saved in your Download folder: a backup Diablo can open on another phone, a readable text copy and a spreadsheet (.csv).` : a.text };
}

/** Finds message backups in Download so they can be opened on a new phone. */
export async function findBackups(): Promise<{ name: string; path: string }[]> {
  const { search } = await import("./files-api");
  const found = await search("diablo-messages", "/storage/emulated/0/Download");
  return found.filter((f) => /diablo-messages-.*\.json$/i.test(f.name)).map((f) => ({ name: f.name, path: f.path }));
}
export async function openBackup(path: string): Promise<Sms[] | null> {
  const { readText } = await import("./files-api");
  const r = readText(path);
  return r.ok ? parseArchive(r.text) : null;
}
