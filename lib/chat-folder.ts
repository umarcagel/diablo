/**
 * The chat library: every conversation is also written, day by day, as readable text files into a folder
 * the user picks (Documents, Downloads, a Drive-synced folder...). Files stay when the app is reinstalled,
 * and are plain text, so they can be copied or shared anywhere. React Native only.
 */
import * as FileSystem from "expo-file-system/legacy";

import { dayKey, formatDay, groupByDay } from "../shared/chat-export";
import type { StoredMessage } from "../shared/backup";
import { buildBackup } from "./storage/store";
import { kv } from "./storage";

const DIR_KEY = "diablo.chatfolder.v1";
const FILES_KEY = "diablo.chatfolder.files.v1";
const STAMP_KEY = "diablo.chatfolder.saved.v1";

export async function chatFolder(): Promise<string | null> {
  try {
    return (await kv.getItem(DIR_KEY)) || null;
  } catch {
    return null;
  }
}

export async function lastSaved(): Promise<string | null> {
  try {
    return (await kv.getItem(STAMP_KEY)) || null;
  } catch {
    return null;
  }
}

export async function stopSaving(): Promise<void> {
  try {
    await kv.removeItem(DIR_KEY);
    await kv.removeItem(FILES_KEY);
  } catch {
    /* ignore */
  }
}

/** Ask the user to pick (or create) a folder. Returns true when one was chosen. */
export async function chooseChatFolder(): Promise<boolean> {
  const perm = await FileSystem.StorageAccessFramework.requestDirectoryPermissionsAsync();
  if (!perm.granted) return false;
  await kv.setItem(DIR_KEY, perm.directoryUri);
  await kv.setItem(FILES_KEY, "{}");
  return true;
}

async function fileMap(): Promise<Record<string, string>> {
  try {
    return JSON.parse((await kv.getItem(FILES_KEY)) ?? "{}") as Record<string, string>;
  } catch {
    return {};
  }
}

async function writeDay(dir: string, day: string, text: string, map: Record<string, string>): Promise<void> {
  const SAF = FileSystem.StorageAccessFramework;
  const known = map[day];
  if (known) {
    try {
      await FileSystem.writeAsStringAsync(known, text, { encoding: FileSystem.EncodingType.UTF8 });
      return;
    } catch {
      delete map[day]; // the file was moved or deleted: make a new one below
    }
  }
  // Maybe the file exists from an earlier run: find it by name before creating a duplicate.
  try {
    const existing = (await SAF.readDirectoryAsync(dir)).find((u) => decodeURIComponent(u).endsWith(`/${day}.txt`) || decodeURIComponent(u).endsWith(`:${day}.txt`));
    if (existing) {
      await FileSystem.writeAsStringAsync(existing, text, { encoding: FileSystem.EncodingType.UTF8 });
      map[day] = existing;
      return;
    }
  } catch {
    /* fall through to create */
  }
  const uri = await SAF.createFileAsync(dir, day, "text/plain");
  await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 });
  map[day] = uri;
}

export type SaveResult = { ok: true; days: number } | { ok: false; reason: string };

/** Write the given messages' days into the folder (all days when `onlyDay` is omitted). */
export async function saveToFolder(messages: StoredMessage[], onlyDay?: string): Promise<SaveResult> {
  const dir = await chatFolder();
  if (!dir) return { ok: false, reason: "No folder chosen yet." };
  try {
    const days = groupByDay(messages);
    const map = await fileMap();
    let n = 0;
    for (const [day, list] of days) {
      if (onlyDay && day !== onlyDay) continue;
      await writeDay(dir, day, formatDay(day, list), map);
      n += 1;
    }
    await kv.setItem(FILES_KEY, JSON.stringify(map));
    await kv.setItem(STAMP_KEY, new Date().toISOString());
    return { ok: true, days: n };
  } catch (e) {
    return { ok: false, reason: `Couldn't write to the folder${e instanceof Error && e.message ? ` (${e.message.slice(0, 80)})` : ""}. Choose the folder again.` };
  }
}

/** Everything ever stored on the phone (current chat plus archives), written out day by day. */
export async function saveEverything(): Promise<SaveResult> {
  const b = await buildBackup(kv);
  return saveToFolder([...b.conversation.archives.flat(), ...b.conversation.messages]);
}

/** Today's file only (cheap; called after new messages). */
export async function saveToday(live: StoredMessage[]): Promise<SaveResult> {
  // Earlier messages of today may already have moved into an archive chunk, so combine both sources.
  const b = await buildBackup(kv);
  return saveToFolder([...b.conversation.archives.flat(), ...b.conversation.messages, ...live], dayKey(new Date().toISOString()));
}

/** Writes one named file (README, index...) into the chat folder, replacing an earlier copy. */
async function writeNamed(dir: string, name: string, mime: string, text: string): Promise<void> {
  const SAF = FileSystem.StorageAccessFramework;
  const map = await fileMap();
  const key = `named:${name}`;
  const known = map[key];
  if (known) {
    try {
      await FileSystem.writeAsStringAsync(known, text, { encoding: FileSystem.EncodingType.UTF8 });
      return;
    } catch {
      delete map[key];
    }
  }
  const uri = await SAF.createFileAsync(dir, name.replace(/\.[^.]+$/, ""), mime);
  await FileSystem.writeAsStringAsync(uri, text, { encoding: FileSystem.EncodingType.UTF8 });
  map[key] = uri;
  await kv.setItem(FILES_KEY, JSON.stringify(map));
}

/** Saves the hand-off pack (README, index, chats.jsonl, memory) into the chat folder. */
export async function saveHandoffToFolder(): Promise<{ ok: true; messages: number } | { ok: false; reason: string }> {
  const dir = await chatFolder();
  if (!dir) return { ok: false, reason: "Choose a chat folder first (Data & backup → Chat library)." };
  try {
    const { buildHandoff } = await import("../shared/handoff");
    const b = await buildBackup(kv);
    const pack = buildHandoff({ messages: [...b.conversation.archives.flat(), ...b.conversation.messages], memories: b.memories, notes: b.notes, tasks: b.tasks });
    await writeNamed(dir, "HANDOFF-README.md", "text/markdown", pack.readme);
    await writeNamed(dir, "chats-index.md", "text/markdown", pack.index);
    await writeNamed(dir, "chats.jsonl", "application/json", pack.jsonl || "\n");
    await writeNamed(dir, "memory.md", "text/markdown", pack.memory);
    return { ok: true, messages: pack.messages };
  } catch (e) {
    return { ok: false, reason: `Couldn't write to the folder${e instanceof Error && e.message ? ` (${e.message.slice(0, 80)})` : ""}.` };
  }
}
