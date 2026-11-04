/** Executes the watch-list tools. Loaded on demand by device-tools. */
import type { WatchKind } from "../shared/monitor";
import { addWatch, latestReports, loadWatches, removeWatch, runMonitors } from "./monitor";

export type MonitorToolOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;

const fail = (e: string): MonitorToolOutcome => ({ ok: false, error: e, summary: e });

export async function runMonitorTool(name: string, a: Args, confirm: Confirm): Promise<MonitorToolOutcome> {
  switch (name) {
    case "monitor_add": {
      if (!(await confirm(`Watch ${String(a.target)} every day and include it in your price report?`))) return fail("You chose not to add it");
      const r = await addWatch(String(a.source) as WatchKind, String(a.target), a.label ? String(a.label) : undefined);
      return r.ok ? { ok: true, summary: `Now watching ${r.watch.label}`, result: { id: r.watch.id, label: r.watch.label } } : fail(r.error);
    }
    case "monitor_list": {
      const list = await loadWatches();
      const text = list.length ? list.map((w, i) => `${i + 1}. ${w.label} (${w.kind})`).join("\n") : "The watch list is empty.";
      return { ok: true, summary: `${list.length} thing${list.length === 1 ? "" : "s"} on the watch list`, result: { text } };
    }
    case "monitor_remove": {
      if (!(await confirm(`Stop watching “${String(a.which)}”?`))) return fail("You chose not to remove it");
      const r = await removeWatch(String(a.which));
      return r.ok ? { ok: true, summary: `Stopped watching ${r.removed.label}`, result: { removed: r.removed.label } } : fail(r.error);
    }
    case "monitor_run_now": {
      const r = await runMonitors();
      return r.ok ? { ok: true, summary: "Price report ready", result: { text: r.report } } : fail(r.error);
    }
    default: {
      const reports = await latestReports();
      if (!reports.length) return { ok: true, summary: "No report yet", result: { text: "There is no report yet. Say “run my daily report”." } };
      return { ok: true, summary: `Latest report (${reports[0].date.slice(0, 10)})`, result: { text: reports[0].text } };
    }
  }
}
