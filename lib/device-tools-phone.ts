/** Executes the phone settings/status and file tools. Loaded on demand by device-tools. */
import { describeFiles, describeStatus, formatBytes, type FileEntry, type PhoneStatus } from "../shared/phone-format";
import { NEEDS_TEXT, nativeBool, nativeJson, nativeVoid, openPermissionScreen, type NativeResult } from "./phone-control";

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
  if (!r.ok) return { ok: false, error: r.error ?? "It did not work.", summary: r.error ?? "It did not work" };
  return { ok: true, summary: okSummary, result: { done: true } };
}

async function files(confirm: Confirm, run: () => NativeResult): Promise<NativeResult | PhoneToolOutcome> {
  if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
  return run();
}
const isOutcome = (x: NativeResult | PhoneToolOutcome): x is PhoneToolOutcome => "summary" in x;

export async function runPhoneControlTool(name: string, a: Args, confirm: Confirm): Promise<PhoneToolOutcome | null> {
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
      const r = await files(confirm, () => nativeJson("searchFiles", String(a.query ?? ""), String(a.kind ?? "any"), minBytes, Number(a.days ?? 0), String(a.folder ?? ""), 40));
      if (isOutcome(r)) return r;
      if (!r.ok) return { ok: false, error: r.error, summary: r.error ?? "Search failed" };
      const items = (r.data?.items ?? []) as FileEntry[];
      const total = Number(r.data?.totalMatches ?? items.length);
      return { ok: true, summary: `Found ${total} file${total === 1 ? "" : "s"}`, result: { items, totalMatches: total, text: describeFiles(items, total) } };
    }
    case "find_duplicates": {
      const r = await files(confirm, () => nativeJson("findDuplicates", 20));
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
    case "move_file":
    case "rename_file":
    case "delete_file":
    case "restore_file":
    case "zip_file":
    case "open_file":
    case "share_file": {
      if (!nativeBool("hasAllFiles")) return needPermission("all_files", confirm);
      const p = String(a.path ?? a.from ?? a.name ?? "");
      const nm = short(p.split("/").pop() ?? p, 40);
      const map: Record<string, { q: string; no: string; run: () => NativeResult; done: string }> = {
        move_file: { q: `Move “${short(p, 80)}” to “${short(String(a.to_folder), 80)}”?`, no: "move the file", run: () => nativeJson("moveFile", String(a.from), String(a.to_folder)), done: `Moved ${nm}` },
        rename_file: { q: `Rename “${short(p, 80)}” to “${short(String(a.new_name), 80)}”?`, no: "rename the file", run: () => nativeJson("renameFile", p, String(a.new_name)), done: `Renamed ${nm}` },
        delete_file: { q: `Move “${short(p, 80)}” to the Diablo recycle folder? You can restore it for 30 days.`, no: "delete the file", run: () => nativeJson("trashFile", p), done: `Moved ${nm} to the recycle folder (kept 30 days)` },
        restore_file: { q: `Put “${short(p, 80)}” back where it came from?`, no: "restore the file", run: () => nativeJson("restoreFile", p), done: `Restored ${nm}` },
        zip_file: { q: `Pack “${short(p, 80)}” into a zip file next to it?`, no: "zip the file", run: () => nativeJson("zipPath", p), done: `Zipped ${nm}` },
        open_file: { q: `Open “${short(p, 80)}”?`, no: "open the file", run: () => nativeJson("openFile", p, false), done: `Opened ${nm}` },
        share_file: { q: `Share “${short(p, 80)}”? You choose where it goes.`, no: "share the file", run: () => nativeJson("openFile", p, true), done: `Opened the share sheet for ${nm}` },
      };
      const m = map[name];
      if (!(await confirm(m.q))) return declined(m.no);
      const r = m.run();
      if (!r.ok) return { ok: false, error: r.error ?? "It did not work.", summary: r.error ?? "It did not work" };
      return { ok: true, summary: m.done, result: r.data ?? { done: true } };
    }
    default:
      return null;
  }
}

export { nativeVoid };
