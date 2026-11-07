import { normalizeSpec, type ReportFormat, type ReportSpec } from "./report";

export type SavedFile = { format: ReportFormat; name: string; mime: string; uri: string | null; path: string | null };
export type SavedReport = { spec: ReportSpec; files: SavedFile[] };

const FORMATS = ["pdf", "xlsx", "csv"];
const VERSION = 1;
const text = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : null);

/** The last report without the file contents (the files themselves live in Downloads). */
export function serializeReport(spec: ReportSpec, files: SavedFile[]): string {
  return JSON.stringify({ v: VERSION, spec, files: files.map(({ format, name, mime, uri, path }) => ({ format, name, mime, uri, path })) });
}

export function parseStoredReport(raw: string | null | undefined): SavedReport | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as { v?: number; spec?: ReportSpec; files?: unknown };
    if (!v || v.v !== VERSION || !v.spec || typeof v.spec !== "object" || !Array.isArray(v.spec.sections) || !Array.isArray(v.files)) return null;
    const files: SavedFile[] = [];
    for (const f of v.files as Record<string, unknown>[]) {
      if (!f || typeof f.format !== "string" || !FORMATS.includes(f.format)) continue;
      const name = text(f.name, 200);
      const mime = text(f.mime, 100);
      if (!name || !mime) continue;
      files.push({ format: f.format as ReportFormat, name, mime, uri: text(f.uri, 500), path: text(f.path, 500) });
    }
    if (!files.length) return null;
    return { spec: normalizeSpec({ ...v.spec, createdAt: typeof v.spec.createdAt === "string" ? v.spec.createdAt : new Date(0).toISOString() }), files };
  } catch {
    return null;
  }
}
