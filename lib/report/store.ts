import type { ReportFormat, ReportSpec } from "../../shared/report";

export type ReportFile = { format: ReportFormat; name: string; mime: string; base64: string; uri: string | null; path: string | null };

/** The report made most recently, kept in memory so it can be opened, shared or sent to Google afterwards. */
let current: { spec: ReportSpec; files: ReportFile[] } | null = null;

export const reportStore = {
  get: () => current,
  set(spec: ReportSpec, files: ReportFile[]) {
    current = { spec, files };
  },
  clear() {
    current = null;
  },
};
