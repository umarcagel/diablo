import * as FileSystem from "expo-file-system/legacy";

import { toVcf } from "../shared/people";

export type Prepared = { ok: true; uri: string; name: string; size: number; note: string } | { ok: false; error: string };

/** All the phone's contacts as one .vcf file in the cache, ready to send. */
export async function contactsVcf(): Promise<Prepared> {
  try {
    const people = await import("./people");
    if (!people.hasPeopleModule()) return { ok: false, error: "Contacts are not available in this version." };
    if (!(await people.allowed("contacts"))) {
      const r = await people.ask("contacts");
      if (!r.ok) return { ok: false, error: r.blocked ? people.BLOCKED_HELP : "Allow contacts for Diablo first, then try again." };
    }
    const list = await people.loadContacts();
    if (!list.length) return { ok: false, error: "There are no contacts on this phone." };
    const uri = `${FileSystem.cacheDirectory}Contacts.vcf`;
    await FileSystem.writeAsStringAsync(uri, toVcf(list));
    const info = await FileSystem.getInfoAsync(uri);
    return { ok: true, uri, name: "Contacts.vcf", size: info.exists ? Number(info.size) || 0 : 0, note: `${list.length} contact${list.length === 1 ? "" : "s"}` };
  } catch {
    return { ok: false, error: "Could not read the contacts." };
  }
}

export async function fileSizeOf(uri: string): Promise<number> {
  try {
    const i = await FileSystem.getInfoAsync(uri);
    return i.exists ? Number(i.size) || 0 : 0;
  } catch {
    return 0;
  }
}
export const removeFile = (uri: string): Promise<void> => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => undefined);

/** Sends a link to the user's other phone (asks which one when there are several). `say` shows the answer. */
export async function continueOnOtherPhone(title: string, url: string, say: (t: string) => void): Promise<void> {
  const link = await import("./link");
  const { appAlert } = await import("./app-alert");
  const peers = link.getConfig().peers;
  if (!peers.length) return say("Pair your other phone first: Menu → Data → My other phone.");
  const send = async (p: (typeof peers)[number]) => {
    say(`Sending to ${p.name}…`);
    const r = await link.sendItem(p, "link", title || url, url);
    say(r.ok ? `Sent to ${p.name}. Open Received there and tap Open the link.` : r.error ?? "Could not send it.");
  };
  if (peers.length === 1) return void send(peers[0]);
  appAlert("Send to which phone?", "", [...peers.slice(0, 3).map((p) => ({ text: p.name, onPress: () => void send(p) })), { text: "Cancel", style: "cancel" as const }]);
}
