import type { ReportFormat, ReportSpec } from "../../shared/report";
import { parseStoredReport, serializeReport } from "../../shared/report-persist";
import type { KV } from "../storage/store";

/** base64 is empty for a file brought back after a restart; it is made again when needed. */
export type ReportFile = { format: ReportFormat; name: string; mime: string; base64: string; uri: string | null; path: string | null };

/** The report made most recently. Its details survive a restart (the files themselves are in Downloads). */
let current: { spec: ReportSpec; files: ReportFile[] } | null = null;
let saver: ((value: string | null) => void) | null = null;

export const reportStore = {
  get: () => current,
  set(spec: ReportSpec, files: ReportFile[]) {
    current = { spec, files };
    saver?.(serializeReport(spec, files));
  },
  clear() {
    current = null;
    saver?.(null);
  },
};

const KEY = "diablo.report.v1";

/** Brings back the last report after a restart and keeps saving it. Call once at start. */
export async function startReportPersistence(kv: Pick<KV, "getItem" | "setItem" | "removeItem">): Promise<void> {
  try {
    const saved = parseStoredReport(await kv.getItem(KEY));
    if (saved && !current) current = { spec: saved.spec, files: saved.files.map((f) => ({ ...f, base64: "" })) };
  } catch {
    // A saved report is a convenience; never block the app.
  }
  saver = (value) => void (value === null ? kv.removeItem(KEY) : kv.setItem(KEY, value)).catch(() => {});
}
