import { describe, expect, it } from "vitest";
import { BACKUP_FORMAT, parseBackupText, validateBackup, type StoredMessage } from "../shared/backup";
import {
  loadArchiveChunk,
  archiveCount,
  ARCHIVE_THRESHOLD_CHARS,
  addMemory,
  addNote,
  addTask,
  buildBackup,
  canUndoImport,
  completeTask,
  deleteConversation,
  deleteMemory,
  findMemory,
  importBackup,
  loadArchives,
  loadMessages,
  previewImport,
  saveMessages,
  searchMemories,
  selectMemoryLines,
  undoLastImport,
  type KV,
} from "../lib/storage/store";

function memoryKV(): KV & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (k) => data.get(k) ?? null,
    setItem: async (k, v) => void data.set(k, v),
    removeItem: async (k) => void data.delete(k),
  };
}

const msg = (id: string, text = "hello", at = "2026-10-30T10:00:00.000Z", role: "user" | "assistant" = "user"): StoredMessage => ({
  id,
  role,
  text,
  createdAt: at,
  kind: "text",
});

describe("conversation persistence", () => {
  it("survives an app restart", async () => {
    const kv = memoryKV();
    await saveMessages(kv, [msg("a"), msg("b", "world")]);
    const { messages, restoredFromBackup } = await loadMessages(kv);
    expect(messages.map((m) => m.id)).toEqual(["a", "b"]);
    expect(restoredFromBackup).toBe(false);
  });

  it("can reuse text the caller already made", async () => {
    const kv = memoryKV();
    const list = [msg("a"), msg("b", "hi")];
    const live = await saveMessages(kv, list, JSON.stringify(list));
    expect(live.length).toBe(2);
    expect((await loadMessages(kv)).messages.map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("restores the previous copy if the main one is corrupted, and keeps the bad one", async () => {
    const kv = memoryKV();
    await saveMessages(kv, [msg("a")]);
    await saveMessages(kv, [msg("a"), msg("b")]);
    kv.data.set("diablo.conversation.v1", "{not json");
    const { messages, restoredFromBackup } = await loadMessages(kv);
    expect(restoredFromBackup).toBe(true);
    expect(messages.map((m) => m.id)).toEqual(["a"]);
    expect(kv.data.get("diablo.conversation.v1.corrupt")).toBe("{not json");
  });

  it("archives old messages instead of losing them when the conversation gets large", async () => {
    const kv = memoryKV();
    const big = "x".repeat(5_000);
    const all = Array.from({ length: 200 }, (_, i) => msg(`m${i}`, big, new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString()));
    expect(JSON.stringify(all).length > ARCHIVE_THRESHOLD_CHARS).toBe(true);
    const live = await saveMessages(kv, all);
    const archives = await loadArchives(kv);
    expect(live.length + archives.flat().length).toBe(200);
    expect(archives.length).toBe(1);
    const ids = new Set([...live, ...archives.flat()].map((m) => m.id));
    expect(ids.size).toBe(200);
  });

  it("keeps the live chat small however long it gets, and loses nothing", async () => {
    const kv = memoryKV();
    let live: ReturnType<typeof msg>[] = [];
    const words = "word ".repeat(60);
    for (let i = 0; i < 1500; i++) {
      live = [...live, msg(`m${i}`, `${words}${i}`, new Date(Date.UTC(2026, 9, 1, 0, i)).toISOString())];
      live = await saveMessages(kv, live);
      expect(JSON.stringify(live).length <= ARCHIVE_THRESHOLD_CHARS + 1000).toBe(true);
    }
    const stored = (await loadMessages(kv)).messages;
    expect(stored.map((m) => m.id)).toEqual(live.map((m) => m.id));
    const n = await archiveCount(kv);
    expect(n > 3).toBe(true);
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(...((await loadArchiveChunk(kv, i)) ?? []).map((m) => m.id));
    ids.push(...stored.map((m) => m.id));
    expect(ids.length).toBe(1500);
    expect(ids.every((id, i) => id === `m${i}`)).toBe(true);
    expect(await loadArchiveChunk(kv, 999)).toBe(null);
  });

  it("only deletes history through the explicit delete function", async () => {
    const kv = memoryKV();
    await saveMessages(kv, [msg("a")]);
    await deleteConversation(kv);
    expect((await loadMessages(kv)).messages).toEqual([]);
  });
});

describe("memory", () => {
  it("stores provenance and timestamps and avoids duplicates", async () => {
    const kv = memoryKV();
    const first = await addMemory(kv, { text: "Prefers short answers", layer: "profile", source: "user_command", origin: "voice-1" });
    const again = await addMemory(kv, { text: "prefers short answers", source: "user_command" });
    expect(first.duplicate).toBe(false);
    expect(again.duplicate).toBe(true);
    expect(first.item.source).toBe("user_command");
    expect(first.item.origin).toBe("voice-1");
    expect(Date.parse(first.item.createdAt) > 0).toBe(true);
  });

  it("finds, disambiguates and forgets", async () => {
    const kv = memoryKV();
    await addMemory(kv, { text: "Sister lives in Abuja", source: "user_command" });
    await addMemory(kv, { text: "Sister works at a bank", source: "user_command" });
    await addMemory(kv, { text: "Phone is a Galaxy A06", layer: "profile", source: "user_command" });
    const many = await findMemory(kv, "sister");
    expect(many.kind).toBe("many");
    const one = await findMemory(kv, "Abuja");
    expect(one.kind).toBe("one");
    if (one.kind === "one") {
      expect(await deleteMemory(kv, one.item.id)).toBe(true);
      expect((await searchMemories(kv)).length).toBe(2);
    }
    expect((await findMemory(kv, "nothing relevant zzz")).kind).toBe("none");
  });

  it("sends only a small relevant slice with each turn", async () => {
    const kv = memoryKV();
    await addMemory(kv, { text: "Phone is a Galaxy A06 with 4 GB RAM", layer: "profile", source: "user_command" });
    for (let i = 0; i < 20; i++) await addMemory(kv, { text: `Unrelated fact number ${i}`, source: "user_command" });
    await addMemory(kv, { text: "Project Falcon launches in March", source: "user_command" });
    const lines = await selectMemoryLines(kv, "when does falcon launch?");
    expect(lines.length <= 8).toBe(true);
    expect(lines.some((l) => l.includes("Falcon"))).toBe(true);
    expect(lines.some((l) => l.startsWith("[profile]"))).toBe(true);
  });
});

describe("notes and tasks", () => {
  it("completes a task by words and reports ambiguity", async () => {
    const kv = memoryKV();
    await addTask(kv, "Buy airtime");
    await addTask(kv, "Buy bread");
    await addNote(kv, "Gate code is on the fridge");
    expect((await completeTask(kv, "airtime")).kind).toBe("one");
    await addTask(kv, "Buy milk");
    expect((await completeTask(kv, "buy")).kind).toBe("many");
  });
});

describe("backup format", () => {
  it("round trips through JSON and validates", async () => {
    const kv = memoryKV();
    await saveMessages(kv, [msg("a"), msg("b", "hi", "2026-10-30T10:01:00.000Z", "assistant")]);
    await addMemory(kv, { text: "Likes plain answers", source: "user_command" });
    await addNote(kv, "a note");
    await addTask(kv, "a task");
    const backup = await buildBackup(kv);
    expect(backup.format).toBe(BACKUP_FORMAT);
    const parsed = parseBackupText(JSON.stringify(backup));
    expect(parsed.ok).toBe(true);
  });

  it("rejects malformed, foreign, and future-version files with readable errors", () => {
    expect(parseBackupText("nope").ok).toBe(false);
    expect(validateBackup({ format: "other" }).ok).toBe(false);
    const future = validateBackup({ format: BACKUP_FORMAT, version: 99 });
    expect(future.ok).toBe(false);
    const bad = validateBackup({
      format: BACKUP_FORMAT,
      version: 1,
      conversation: { messages: [{ id: "x", role: "system", text: "t", createdAt: "2026-01-01T00:00:00Z" }] },
    });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors[0]).toMatch(/role/);
  });

  it("imports without overwriting local data, previews first, and can be undone", async () => {
    const kv = memoryKV();
    await saveMessages(kv, [msg("local", "mine")]);
    await addMemory(kv, { text: "local memory", source: "user_command" });

    const other = memoryKV();
    await saveMessages(other, [msg("local", "DIFFERENT TEXT"), msg("remote", "theirs", "2026-10-29T10:00:00.000Z")]);
    await addMemory(other, { text: "remote memory", source: "agent" });
    const parsed = validateBackup(await buildBackup(other));
    if (!parsed.ok) throw new Error("fixture invalid");

    const preview = await previewImport(kv, parsed.backup);
    expect(preview.messagesAdded).toBe(1);
    expect(preview.memoriesAdded).toBe(1);

    const summary = await importBackup(kv, parsed.backup);
    expect(summary.messagesAdded).toBe(1);
    const { messages } = await loadMessages(kv);
    expect(messages.map((m) => m.id)).toEqual(["remote", "local"]);
    expect(messages.find((m) => m.id === "local")?.text).toBe("mine");
    expect((await searchMemories(kv)).length).toBe(2);

    expect(await canUndoImport(kv)).toBe(true);
    expect(await undoLastImport(kv)).toBe(true);
    expect((await loadMessages(kv)).messages.map((m) => m.id)).toEqual(["local"]);
    expect((await searchMemories(kv)).length).toBe(1);
    expect(await canUndoImport(kv)).toBe(false);
  });
});
