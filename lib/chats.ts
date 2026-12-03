/** Saved chats on this phone. The live chat stays where it always was; "New chat" files it here. */
import { newId, parseStoredMessages, type StoredMessage } from "../shared/backup";
import { makeMeta, matchesQuery, parseIndex, sortChats, upsertMeta, worthSaving, type ChatMeta } from "../shared/chats";
import { kv } from "./storage";

const INDEX = "diablo.chats.index.v1";
const BODY = (id: string) => `diablo.chats.body.v1.${id}`;

export async function listChats(): Promise<ChatMeta[]> {
  try {
    const raw = await kv.getItem(INDEX);
    return raw ? parseIndex(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}

async function writeIndex(list: ChatMeta[]): Promise<void> {
  await kv.setItem(INDEX, JSON.stringify(list));
}

/** Files the chat away. Returns false when there was nothing worth saving. Body first, then the list, so a crash never loses a chat. */
export async function saveChat(messages: StoredMessage[], id?: string): Promise<boolean> {
  if (!worthSaving(messages)) return false;
  const chatId = id ?? newId("chat");
  const old = (await listChats()).find((c) => c.id === chatId);
  await kv.setItem(BODY(chatId), JSON.stringify(messages));
  await writeIndex(upsertMeta(await listChats(), makeMeta(chatId, messages, old?.title)));
  return true;
}

export async function loadChat(id: string): Promise<StoredMessage[] | null> {
  try {
    const raw = await kv.getItem(BODY(id));
    return raw ? parseStoredMessages(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/** Takes the chat out of the saved list (it becomes the live chat). The body is removed only after the list is updated. */
export async function takeChat(id: string): Promise<StoredMessage[] | null> {
  const messages = await loadChat(id);
  if (!messages) return null;
  await writeIndex((await listChats()).filter((c) => c.id !== id));
  await kv.removeItem(BODY(id));
  return messages;
}

export async function deleteChat(id: string): Promise<void> {
  await writeIndex((await listChats()).filter((c) => c.id !== id));
  await kv.removeItem(BODY(id));
}

export async function renameChat(id: string, title: string): Promise<void> {
  const clean = title.trim().slice(0, 60);
  if (!clean) return;
  const list = await listChats();
  await writeIndex(sortChats(list.map((c) => (c.id === id ? { ...c, title: clean } : c))));
}

/** Titles first, then the words inside the chats. */
export async function searchChats(query: string): Promise<ChatMeta[]> {
  const list = await listChats();
  if (!query.trim()) return list;
  const out: ChatMeta[] = [];
  for (const c of list) {
    if (matchesQuery(`${c.title} ${c.preview}`, query)) {
      out.push(c);
      continue;
    }
    const body = await loadChat(c.id);
    if (body && matchesQuery(body.map((m) => m.text).join("\n"), query)) out.push(c);
  }
  return out;
}
