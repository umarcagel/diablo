/** Executes the phone settings/status and file tools. Loaded on demand by device-tools. */
import {
  describeFiles,
  describeHits,
  describeRemoval,
  describeSpace,
  describeStatus,
  describeTidy,
  duplicatesToRemove,
  formatBytes,
  oldDownloads,
  planTidy,
  type ContentHit,
  type FileEntry,
  type IndexStatus,
  describeIndex,
  type PhoneStatus,
  type SpaceReport,
  type TidyMove,
} from "../shared/phone-format";
import { callAsync } from "./files-api";
import { describeSearch } from "../shared/phone-search";
import { NEEDS_TEXT, nativeBool, nativeJson, nativeVoid, openPermissionScreen, type NativeResult } from "./phone-control";
import { reportError } from "./report-error";

export type PhoneToolOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;

const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const declined = (what: string): PhoneToolOutcome => ({ ok: false, error: "The user declined.", summary: `You chose not to ${what}` });

/** If a one-time permission is missing, explain it, open the screen if the user agrees, and stop. */
async function needPermission(needs: "write_settings" | "dnd" | "all_files", confirm: Confirm): Promise<PhoneToolOutcome> {
  const yes = await confirm(NEEDS_TEXT[needs]);
  if (yes) {
    try {
      openPermissionScreen(needs);
    } catch {
      /* the screen may not exist on this phone */
    }
  }
  return {
    ok: false,
    error: "A one-time Android permission is needed first. The user was shown the settings screen; ask them to try again after switching it on.",
    summary: yes ? "Opened the permission screen — switch it on, then ask me again" : "Permission not granted yet",
  };
}

async function change(
  confirm: Confirm,
  question: string,
  declineText: string,
  needs: "write_settings" | "dnd" | null,
  run: () => NativeResult,
  okSummary: string,
): Promise<PhoneToolOutcome> {
  if (needs === "write_settings" && !nativeBool("canWriteSettings")) return needPermission(needs, confirm);
  if (needs === "dnd" && !nativeBool("hasDndAccess")) return needPermission(needs, confirm);
  if (!(await confirm(question))) return declined(declineText);
  const r = run();
  if (!r.ok && r.needs) return needPermission(r.needs as "write_settings" | "dnd", confirm);
  if (!r.ok) return { ok: false, error: r.error ?? "That did not work.", summary: r.error ?? "That did not work." };
  return { ok: true, summary: okSummary, result: { done: true } };
}

async function files(confirm: Confirm, run: () => NativeResult | Promise<NativeResult>): Promise<NativeResult | PhoneToolOutcome> {
  if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
  return run();
}
const isOutcome = (x: NativeResult | PhoneToolOutcome): x is PhoneToolOutcome => "summary" in x;

const TIDY_LOG_KEY = "diablo.tidy.last";
const mem: { tidy: TidyMove[] } = { tidy: [] };

/** The last tidy-up is kept as a plain file (not in the shared app storage), so a big tidy can never fail to save or load. */
const tidyFile = async () => {
  const FS = await import("expo-file-system/legacy");
  return { FS, path: `${FS.documentDirectory}tidy-last.json` };
};
async function loadTidy(): Promise<TidyMove[]> {
  if (mem.tidy.length) return mem.tidy;
  try {
    const { FS, path } = await tidyFile();
    if ((await FS.getInfoAsync(path)).exists) return JSON.parse(await FS.readAsStringAsync(path)) as TidyMove[];
  } catch (e) {
    reportError("tidy log", e);
  }
  try {
    // an older version kept it in the shared app storage
    const { default: AsyncStorage } = await import("@react-native-async-storage/async-storage");
    const raw = await AsyncStorage.getItem(TIDY_LOG_KEY);
    return raw ? (JSON.parse(raw) as TidyMove[]) : [];
  } catch {
    return [];
  }
}
async function saveTidy(moves: TidyMove[]) {
  mem.tidy = moves;
  try {
    const { FS, path } = await tidyFile();
    await FS.writeAsStringAsync(path, JSON.stringify(moves));
  } catch (e) {
    reportError("tidy log", e); // the in-memory copy still allows an undo during this session
  }
}

async function recycleAll(items: FileEntry[]): Promise<number> {
  let n = 0;
  for (const f of items) if (nativeJson("trashFile", f.path).ok) n++;
  return n;
}

export async function runPhoneControlTool(name: string, a: Args, confirm: Confirm): Promise<PhoneToolOutcome | null> {
  switch (name) {
    case "space_report":
    case "cleanup_group":
    case "tidy_downloads":
    case "undo_tidy":
    case "search_inside_files":
    case "share_best_match":
    case "smart_find":
    case "file_index":
      return runFileExtras(name, a, confirm);
    case "pdf_add_page_numbers":
    case "images_to_pdf":
    case "pdf_to_images":
    case "text_to_pdf":
      return runPdf(name, a, confirm);
  }
  switch (name) {
    case "phone_status": {
      const r = nativeJson("phoneStatus");
      if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Could not read the phone status" };
      const text = describeStatus(r.data as PhoneStatus);
      return { ok: true, summary: text.split("\n")[0] || "Read phone status", result: { status: r.data, text } };
    }
    case "set_brightness":
      return change(confirm, `Set the screen brightness to ${a.percent}%?`, "change the brightness", "write_settings", () => nativeJson("setBrightness", Number(a.percent)), `Brightness set to ${a.percent}%`);
    case "set_screen_timeout":
      return change(confirm, `Keep the screen on for ${a.seconds} seconds before it locks?`, "change the screen timeout", "write_settings", () => nativeJson("setScreenTimeout", Number(a.seconds)), `Screen timeout set to ${a.seconds} s`);
    case "set_volume":
      return change(confirm, `Set the ${a.kind} volume to ${a.percent}%?`, "change the volume", a.kind === "ring" ? "dnd" : null, () => nativeJson("setVolume", String(a.kind), Number(a.percent)), `${a.kind} volume set to ${a.percent}%`);
    case "set_do_not_disturb":
      return change(confirm, a.on ? "Turn do not disturb on?" : "Turn do not disturb off?", "change do not disturb", "dnd", () => nativeJson("setDnd", Boolean(a.on)), a.on ? "Do not disturb is on" : "Do not disturb is off");
    case "set_flashlight":
      return change(confirm, a.on ? "Turn the flashlight on?" : "Turn the flashlight off?", "use the flashlight", null, () => nativeJson("setFlashlight", Boolean(a.on)), a.on ? "Flashlight on" : "Flashlight off");
    case "open_settings_screen": {
      if (!(await confirm(`Open the ${String(a.screen).replace("_", " ")} settings screen?`))) return declined("open settings");
      return nativeBool("openScreen", String(a.screen))
        ? { ok: true, summary: `Opened ${String(a.screen).replace("_", " ")} settings`, result: { opened: a.screen } }
        : { ok: false, error: "Could not open that screen.", summary: "Could not open that settings screen" };
    }

    case "list_folder": {
      const r = await files(confirm, () => nativeJson("listFiles", String(a.path ?? ""), 100));
      if (isOutcome(r)) return r;
      if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Could not list that folder" };
      const items = (r.data?.items ?? []) as FileEntry[];
      return { ok: true, summary: `Listed ${items.length} items`, result: { items, text: describeFiles(items) } };
    }
    case "find_files": {
      const minBytes = typeof a.min_mb === "number" ? Math.round(a.min_mb * 1024 * 1024) : 0;
      const r = await files(confirm, () => callAsync("searchFiles", String(a.query ?? ""), String(a.kind ?? "any"), minBytes, Number(a.days ?? 0), String(a.folder ?? ""), 40));
      if (isOutcome(r)) return r;
      if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Search failed" };
      const items = (r.data?.items ?? []) as FileEntry[];
      const total = Number(r.data?.totalMatches ?? items.length);
      return { ok: true, summary: `Found ${total} file${total === 1 ? "" : "s"}`, result: { items, totalMatches: total, text: describeFiles(items, total) } };
    }
    case "find_duplicates": {
      const r = await files(confirm, () => callAsync("findDuplicates", 20));
      if (isOutcome(r)) return r;
      if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Search failed" };
      const groups = (r.data?.groups ?? []) as { size: number; files: FileEntry[] }[];
      const text = groups.map((g, i) => `Group ${i + 1} (${formatBytes(g.size)} each):\n${g.files.map((f) => `  ${f.path}`).join("\n")}`).join("\n");
      return { ok: true, summary: `Found ${groups.length} duplicate group${groups.length === 1 ? "" : "s"}`, result: { groups, text: text || "No duplicates found." } };
    }
    case "list_recycle": {
      const r = await files(confirm, () => nativeJson("listRecycle"));
      if (isOutcome(r)) return r;
      if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Could not open the recycle folder" };
      const items = (r.data?.items ?? []) as { name: string; size: number }[];
      return { ok: true, summary: `${items.length} item${items.length === 1 ? "" : "s"} in the recycle folder`, result: { items, text: items.map((i) => `${i.name} (${formatBytes(i.size)})`).join("\n") || "Empty." } };
    }
    case "copy_file":
    case "copy_files":
    case "move_files":
    case "copy_matching":
    case "move_matching":
    case "make_folder":
    case "undo_file_move":
    case "move_file":
    case "rename_file":
    case "restore_file":
    case "zip_file": {
      // Copy, move, rename, zip and make-folder run at once. Only deleting asks (below).
      if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
      const files = await import("./files-api");
      const dest = String(a.to_folder ?? "");
      const lines = (v: unknown) => String(v ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
      const wrap = (t: { ok: boolean; text: string; error?: string; done: number; failed: number }): PhoneToolOutcome =>
        t.ok ? { ok: true, summary: t.text, result: { done: t.done, failed: t.failed, text: t.text } } : { ok: false, error: t.error ?? t.text, summary: t.text };
      switch (name) {
        case "copy_file":
          return wrap(await files.transfer("copy", [String(a.from)], dest));
        case "move_file":
          return wrap(await files.transfer("move", [String(a.from)], dest));
        case "copy_files":
          return wrap(await files.transfer("copy", lines(a.paths), dest));
        case "move_files":
          return wrap(await files.transfer("move", lines(a.paths), dest));
        case "copy_matching":
        case "move_matching": {
          const o = { folder: String(a.folder ?? ""), query: String(a.query ?? ""), fileKind: String(a.kind ?? "any"), minMb: Number(a.min_mb ?? 0), days: Number(a.days ?? 0) };
          return wrap(await files.transferMatching(name === "copy_matching" ? "copy" : "move", o, dest));
        }
        case "undo_file_move":
          return wrap(await files.undoLastMove());
        case "make_folder": {
          const r = files.makeFolder(String(a.parent ?? ""), String(a.name));
          return r.ok ? { ok: true, summary: `Created the folder ${short(String(a.name), 40)}`, result: r.data ?? { done: true } } : { ok: false, error: r.error ?? "That did not work.", summary: r.error ?? "That did not work." };
        }
        default: {
          const p = String(a.path ?? a.name ?? "");
          const nm = short(p.split("/").pop() ?? p, 40);
          const r = name === "rename_file" ? files.renameItem(p, String(a.new_name)) : name === "restore_file" ? files.restoreItem(p) : await files.zipItem(p);
          const done = name === "rename_file" ? `Renamed ${nm}` : name === "restore_file" ? `Restored ${nm}` : `Zipped ${nm}`;
          return r.ok ? { ok: true, summary: done, result: r.data ?? { done: true } } : { ok: false, error: r.error ?? "That did not work.", summary: r.error ?? "That did not work." };
        }
      }
    }
    case "read_document_aloud":
    case "keep_document_as_note":
    case "find_document_tasks": {
      if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
      const path = await resolveFile(String(a.path), "document");
      const fileName = (path ?? "").split("/").pop() ?? "";
      const { docKind } = await import("../shared/docs");
      if (!path || !docKind(fileName)) return { ok: false, error: `I could not find a PDF, Word, Excel or PowerPoint file matching “${short(String(a.path), 40)}”.`, summary: "Could not find that document" };
      const acts = await import("./doc-actions");
      const { kv } = await import("./storage");
      const r = name === "read_document_aloud" ? await acts.readDocumentAloud(path, fileName) : name === "keep_document_as_note" ? await acts.saveDocumentAsNote(kv, path, fileName) : await acts.findDocumentTasks(kv, path, fileName);
      return r.ok ? { ok: true, summary: r.message ?? "Done", result: { done: true, file: fileName, note: r.message } } : { ok: false, error: r.error ?? "That did not work.", summary: r.error ?? "That did not work." };
    }
    case "wifi_share":
    case "copy_app_apks":
    case "unzip_file":
    case "zip_files":
    case "folder_size":
    case "create_text_file":
    case "batch_rename": {
      if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
      const files = await import("./files-api");
      const lines = (v: unknown) => String(v ?? "").split("\n").map((x) => x.trim()).filter(Boolean);
      const bad = (e?: string): PhoneToolOutcome => ({ ok: false, error: e ?? "That did not work.", summary: e ?? "That did not work." });
      if (name === "wifi_share") {
        if (a.action === "stop") {
          files.wifiStop();
          return { ok: true, summary: "Wi-Fi sharing stopped", result: { running: false } };
        }
        const r = files.wifiStart();
        if (!r.ok) return bad(r.error);
        const urls = r.status?.urls ?? [];
        return { ok: true, summary: urls.length ? `Sharing at ${urls[0]}` : "Sharing is on, but the phone is not on Wi-Fi yet", result: { running: true, urls, note: "The PIN is shown on the Files screen, under Share files over Wi-Fi." } };
      }
      if (name === "copy_app_apks") {
        const all = await files.installedApps();
        const want = lines(a.apps).map((x) => x.toLowerCase());
        const pick = want.includes("all") ? all.filter((x) => !x.system) : all.filter((x) => want.some((w) => x.label.toLowerCase().includes(w)));
        if (!pick.length) return bad("No installed app matched those names.");
        const r = await files.backupApps(pick.map((x) => x.package));
        if (!r.ok || !r.result) return bad(r.error);
        return { ok: true, summary: `Copied ${r.result.done.length} app${r.result.done.length === 1 ? "" : "s"}`, result: { folder: r.result.folder, saved: r.result.done.map((d) => d.label), failed: r.result.failed.length } };
      }
      if (name === "unzip_file") {
        const r = await files.unzipItem(String(a.path));
        return r.ok ? { ok: true, summary: `Unzipped ${Number(r.data?.files ?? 0)} files`, result: r.data ?? { done: true } } : bad(r.error);
      }
      if (name === "zip_files") {
        const r = await files.zipPaths(lines(a.paths), String(a.name ?? ""));
        return r.ok ? { ok: true, summary: `Made ${short(String(r.data?.path ?? "").split("/").pop() ?? "a zip", 40)}`, result: r.data ?? { done: true } } : bad(r.error);
      }
      if (name === "folder_size") {
        const r = await files.folderSize(String(a.path ?? ""));
        if (!r) return bad("That folder could not be measured.");
        const text = `${formatBytes(r.bytes)} in ${r.files} files${r.partial ? " (stopped early, so the real total is larger)" : ""}`;
        return { ok: true, summary: text, result: { ...r, text } };
      }
      if (name === "create_text_file") {
        const r = files.createText(String(a.folder ?? ""), String(a.name), String(a.text ?? ""));
        return r.ok ? { ok: true, summary: `Created ${short(String(r.data?.path ?? "").split("/").pop() ?? "a file", 40)}`, result: r.data ?? { done: true } } : bad(r.error);
      }
      const paths = lines(a.paths);
      if (!paths.length) return bad("There are no files to rename.");
      const parent = paths[0].split("/").slice(0, -1).join("/");
      const sib = files.browse(parent, true);
      const o = { mode: a.mode === "replace" ? ("replace" as const) : ("pattern" as const), pattern: String(a.pattern ?? "{name}"), find: String(a.find ?? ""), replace: String(a.replace ?? ""), start: Number(a.start ?? 1), pad: Number(a.pad ?? 0) };
      const r = await files.renameMany(paths.map((p) => ({ path: p, name: p.split("/").pop() ?? p })), o, sib.ok ? sib.items.map((i) => i.name) : []);
      return r.done.length ? { ok: true, summary: r.text, result: { text: r.text } } : bad(r.text);
    }
    case "device_notes":
    case "organize_notes": {
      if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
      const dn = await import("./devnotes");
      const sh = await import("../shared/devnotes");
      const loaded = dn.loadDeviceNotes();
      if (!loaded.ok) return { ok: false, error: loaded.error, summary: "Could not look at the notes" };
      const { notes, total, read } = loaded.data;
      const note = read < total ? ` (Diablo has read ${read} of ${total} files so far; the rest are still being read in the background)` : "";
      if (name === "organize_notes") {
        const r = await dn.makeTidyCopy(notes);
        return r.ok ? { ok: true, summary: r.text, result: { text: r.text } } : { ok: false, error: r.text, summary: r.text };
      }
      const act = String(a.action ?? "list");
      const topic = typeof a.topic === "string" && a.topic !== "any" ? (a.topic as import("../shared/devnotes").TopicId) : undefined;
      if (act === "topics") {
        const t = sh.topicCounts(notes).map((x) => `${x.label}: ${x.count}`).join("\n");
        return { ok: true, summary: `${notes.length} notes on the phone`, result: { text: (t || "No notes found.") + note } };
      }
      if (act === "read") {
        const p = String(a.path ?? "");
        const r = dn.readDeviceNote(p);
        if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Could not read it" };
        return { ok: true, summary: `Read ${short(p.split("/").pop() ?? p, 40)}`, result: { text: r.text.slice(0, 8000), truncated: r.truncated || r.text.length > 8000 } };
      }
      const hits = act === "search" ? sh.searchDeviceNotes(notes, String(a.query ?? ""), topic) : notes.filter((n) => !topic || n.topic === topic);
      return { ok: true, summary: `Found ${hits.length} note${hits.length === 1 ? "" : "s"}`, result: { total: hits.length, text: sh.describeNotes(hits) + note } };
    }
    case "delete_file":
    case "open_file":
    case "share_file": {
      if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
      const p = String(a.path ?? "");
      const nm = short(p.split("/").pop() ?? p, 40);
      const map: Record<string, { q: string; no: string; run: () => NativeResult; done: string }> = {
        delete_file: { q: `Move “${short(p, 80)}” to the Diablo recycle folder? You can restore it for 30 days.`, no: "delete the file", run: () => nativeJson("trashFile", p), done: `Moved ${nm} to the recycle folder (kept 30 days)` },
        open_file: { q: `Open “${short(p, 80)}”?`, no: "open the file", run: () => nativeJson("openFile", p, false), done: `Opened ${nm}` },
        share_file: { q: `Share “${short(p, 80)}”? You choose where it goes.`, no: "share the file", run: () => nativeJson("openFile", p, true), done: `Opened the share sheet for ${nm}` },
      };
      const m = map[name];
      if (!(await confirm(m.q))) return declined(m.no);
      const r = m.run();
      if (!r.ok) return { ok: false, error: r.error ?? "That did not work.", summary: r.error ?? "That did not work." };
      return { ok: true, summary: m.done, result: r.data ?? { done: true } };
    }
    default:
      return null;
  }
}

export { nativeVoid };

async function runFileExtras(name: string, a: Args, confirm: Confirm): Promise<PhoneToolOutcome> {
  if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
  const fail = (e: string): PhoneToolOutcome => ({ ok: false, error: e, summary: e });
  switch (name) {
    case "space_report": {
      const r = await callAsync("spaceReport");
      if (!r.ok) return fail(r.error ?? "Could not read storage.");
      const dup = await callAsync("findDuplicates", 30);
      const groups = (dup.ok ? ((dup.data?.groups ?? []) as { size: number; files: FileEntry[] }[]) : []);
      const extra = duplicatesToRemove(groups);
      const dupBytes = extra.reduce((n, f) => n + f.size, 0);
      const apks = await callAsync("searchFiles", "", "apk", 0, 0, "", 100);
      const apkItems = apks.ok ? ((apks.data?.items ?? []) as FileEntry[]) : [];
      const apkBytes = apkItems.reduce((n, f) => n + f.size, 0);
      const text = describeSpace(r.data as SpaceReport, dupBytes, extra.length, apkBytes, apkItems.length);
      return { ok: true, summary: "Storage report ready", result: { text } };
    }
    case "cleanup_group": {
      let items: FileEntry[] = [];
      let label = "";
      if (a.group === "duplicates") {
        const dup = await callAsync("findDuplicates", 30);
        items = duplicatesToRemove(dup.ok ? ((dup.data?.groups ?? []) as { size: number; files: FileEntry[] }[]) : []);
        label = "duplicate copies (the oldest copy of each is kept)";
      } else if (a.group === "installers") {
        const r = await callAsync("searchFiles", "", "apk", 0, 0, "", 100);
        items = r.ok ? ((r.data?.items ?? []) as FileEntry[]) : [];
        label = "installer files (APKs)";
      } else {
        const r = nativeJson("listFiles", "Download", 200);
        items = oldDownloads(r.ok ? ((r.data?.items ?? []) as FileEntry[]) : [], Date.now());
        label = "downloads not touched for 90 days";
      }
      if (!items.length) return { ok: true, summary: `No ${label.split(" (")[0]} to remove`, result: { text: "Nothing to remove." } };
      if (!(await confirm(`Move these ${label} to the Diablo recycle folder? You can restore them for 30 days.\n\n${describeRemoval(items)}`))) return declined("clean up");
      const n = await recycleAll(items);
      return { ok: true, summary: `Moved ${n} files to the recycle folder (kept 30 days)`, result: { moved: n } };
    }
    case "tidy_downloads": {
      const r = nativeJson("listFiles", "Download", 200);
      if (!r.ok) return fail(r.error ?? "Could not read Downloads.");
      const moves = planTidy((r.data?.items ?? []) as FileEntry[]);
      if (!moves.length) return { ok: true, summary: "Downloads is already tidy", result: { text: "Nothing to sort." } };
      if (!(await confirm(`Sort your Downloads folder?\n\n${describeTidy(moves)}\n\nYou can undo this.`))) return declined("tidy Downloads");
      const done: TidyMove[] = [];
      for (const m of moves) {
        const mv = await callAsync("moveFile", m.from, m.to);
        if (mv.ok) done.push({ ...m, from: m.from, to: String(mv.data?.path ?? `${m.to}/${m.name}`) });
      }
      await saveTidy(done);
      return { ok: true, summary: `Sorted ${done.length} files in Downloads (say “undo tidy” to reverse)`, result: { moved: done.length } };
    }
    case "undo_tidy": {
      const log = await loadTidy();
      if (!log.length) return { ok: true, summary: "Nothing to undo", result: { text: "There is no tidy to undo." } };
      if (!(await confirm(`Put ${log.length} files back into Downloads?`))) return declined("undo the tidy");
      let n = 0;
      for (const m of log) {
        const back = m.from.includes("/") ? m.from.slice(0, m.from.lastIndexOf("/")) : "Download";
        if ((await callAsync("moveFile", m.to, back)).ok) n++;
      }
      await saveTidy([]);
      return { ok: true, summary: `Put ${n} files back`, result: { moved: n } };
    }
    case "file_index": {
      if (a.action === "refresh") nativeJson("indexRefresh", true);
      const st = nativeJson("indexStatus");
      const text = describeIndex((st.data ?? {}) as IndexStatus);
      return { ok: true, summary: a.action === "refresh" ? "Updating the file index" : "File index status", result: { text: a.action === "refresh" ? `Updating the file index in the background. ${text}` : text } };
    }
    case "smart_find": {
      const { searchFiles } = await import("./phone-search");
      const res = await searchFiles({ q: String(a.query ?? ""), kind: String(a.kind ?? "any"), label: String(a.label ?? ""), days: Number(a.days ?? 0), limit: 30 });
      if (!res) return { ok: true, summary: "Still building the file index", result: { text: "I am still building the file index for the first time. Try again in a minute or two." } };
      return { ok: true, summary: `Found ${res.totalMatches} file${res.totalMatches === 1 ? "" : "s"}`, result: { items: res.items, totalMatches: res.totalMatches, text: describeSearch(res) } };
    }
    case "search_inside_files": {
      const { searchFiles } = await import("./phone-search");
      const res = await searchFiles({ q: String(a.query), where: "content", under: String(a.folder ?? ""), limit: 30 });
      if (res) {
        return { ok: true, summary: `Found ${res.totalMatches} file${res.totalMatches === 1 ? "" : "s"} containing that`, result: { items: res.items, totalMatches: res.totalMatches, text: describeSearch(res) } };
      }
      const r = await callAsync("searchContent", String(a.query), String(a.folder ?? ""), 15);
      if (!r.ok) return fail(r.error ?? "Search failed.");
      const items = (r.data?.items ?? []) as ContentHit[];
      const note = r.data?.timedOut ? "\n\n(I stopped after 25 seconds; narrow it to a folder to search deeper.)" : "\n\n(Looks inside text files and Word documents, not PDFs or photos.)";
      return { ok: true, summary: `Found ${items.length} file${items.length === 1 ? "" : "s"} containing that`, result: { items, text: describeHits(items) + note } };
    }
    default: {
      const r = await callAsync("searchFiles", String(a.query), String(a.kind ?? "any"), 0, 0, "", 1);
      const hit = r.ok ? ((r.data?.items ?? []) as FileEntry[])[0] : undefined;
      if (!hit) return fail(`No file matches “${short(String(a.query), 40)}”.`);
      const date = hit.modified ? new Date(hit.modified).toISOString().slice(0, 10) : "";
      if (!(await confirm(`Share this file?\n\n${hit.path} (${formatBytes(hit.size)}, ${date})\n\nYou choose where it goes.`))) return declined("share the file");
      const o = nativeJson("openFile", hit.path, true);
      if (!o.ok) return fail(o.error ?? "Could not share it.");
      return { ok: true, summary: `Opened the share sheet for ${short(hit.name, 40)}`, result: { shared: hit.path } };
    }
  }
}

/** A path with a folder in it is used as is; anything else is looked up by name (newest match). */
async function resolveFile(spec: string, kind: string): Promise<string | null> {
  const s = spec.trim();
  if (s.includes("/")) return s;
  const r = await callAsync("searchFiles", s.replace(/\.[a-z0-9]{2,4}$/i, ""), kind, 0, 0, "", 1);
  const hit = r.ok ? ((r.data?.items ?? []) as FileEntry[])[0] : undefined;
  return hit ? hit.path : null;
}

async function runPdf(name: string, a: Args, confirm: Confirm): Promise<PhoneToolOutcome> {
  if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
  const fail = (e: string): PhoneToolOutcome => ({ ok: false, error: e, summary: e });
  const finish = (r: NativeResult, what: string, withPages = true): PhoneToolOutcome => {
    if (!r.ok) return fail(r.error ?? "That did not work.");
    const pages = Number(r.data?.pages ?? 0);
    return { ok: true, summary: `${what}: ${String(r.data?.path)}${withPages && pages ? ` (${pages} page${pages === 1 ? "" : "s"})` : ""}`, result: { path: r.data?.path, pages } };
  };
  switch (name) {
    case "pdf_add_page_numbers": {
      const path = await resolveFile(String(a.path), "document");
      if (!path || !/\.pdf$/i.test(path)) return fail(`I could not find a PDF matching “${short(String(a.path), 40)}”.`);
      if (!(await confirm(`Add page numbers to “${short(path, 80)}”?\n\nA new copy is made; the original stays as it is.`))) return declined("number the pages");
      return finish(await callAsync("pdfAddPageNumbers", path, String(a.position ?? "bottom_center"), Number(a.start ?? 1), String(a.style ?? "number")), "Numbered copy saved");
    }
    case "pdf_to_images": {
      const path = await resolveFile(String(a.path), "document");
      if (!path || !/\.pdf$/i.test(path)) return fail(`I could not find a PDF matching “${short(String(a.path), 40)}”.`);
      if (!(await confirm(`Save each page of “${short(path, 80)}” as a picture in a new folder next to it?`))) return declined("convert the PDF");
      return finish(await callAsync("pdfToImages", path, String(a.format ?? "png")), "Pictures saved in");
    }
    case "images_to_pdf": {
      let paths: string[] = [];
      if (typeof a.latest_images === "number") {
        const r = await callAsync("searchFiles", "", "image", 0, 0, "", Number(a.latest_images));
        paths = ((r.ok ? r.data?.items : []) as FileEntry[]).map((f) => f.path).reverse();
      } else {
        for (const line of String(a.paths ?? "").split("\n").map((l) => l.trim()).filter(Boolean)) {
          const p = await resolveFile(line, "image");
          if (p) paths.push(p);
        }
      }
      if (!paths.length) return fail("I could not find those pictures.");
      if (!(await confirm(`Make one PDF from ${paths.length} picture${paths.length === 1 ? "" : "s"}?\n\n${paths.slice(0, 6).map((p) => `• ${short(p, 70)}`).join("\n")}${paths.length > 6 ? `\n…and ${paths.length - 6} more` : ""}`))) return declined("make the PDF");
      return finish(await callAsync("pdfImagesToPdf", JSON.stringify(paths), String(a.name ?? "Pictures")), "PDF saved");
    }
    default: {
      const text = String(a.text ?? "");
      if (!(await confirm(`Save this text as a PDF?\n\n“${short(text, 160)}”`))) return declined("make the PDF");
      return finish(await callAsync("pdfTextToPdf", text, String(a.title ?? "")), "PDF saved");
    }
  }
}
