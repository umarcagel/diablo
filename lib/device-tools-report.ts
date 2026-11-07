import { toBase64 } from "../shared/zip";
import { parseRows } from "../shared/google-api";
import { FORMAT_INFO, csvBytes, fileName, reportFromOffers, reportFromRows, sheetRows, specToPdfJson, specToText, specToXlsx, type ReportFormat, type ReportSpec } from "../shared/report";
import { researchStore } from "./research/store";
import { reportStore, type ReportFile } from "./report/store";
import { nativeMedia, type NativeMedia } from "./media/native";
import type { Offer } from "../shared/research";

export type ReportOutcome = { ok: boolean; summary: string; result?: Record<string, unknown>; error?: string };
type Args = Record<string, string | number | boolean>;
type Confirm = (message: string) => Promise<boolean>;

/** Everything that touches the phone, Google or the clock can be replaced so the flow is tested without them. */
export type ReportDeps = {
  native?: () => Pick<NativeMedia, "renderReportPdf" | "saveFile" | "shareUri" | "openUri"> | null;
  google?: (action: string, params: Record<string, unknown>) => Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }>;
  offers?: () => Offer[];
  now?: () => Date;
};

const fail = (e: string): ReportOutcome => ({ ok: false, error: e, summary: e });
const declined = (what: string): ReportOutcome => ({ ok: false, error: "The user declined.", summary: `You chose not to ${what}` });
const FOLDER = "Downloads/Diablo Reports";
const FORMATS: ReportFormat[] = ["pdf", "xlsx", "csv"];

async function defaultGoogle(action: string, params: Record<string, unknown>) {
  const { googleCall } = await import("./google"); // loaded on demand: needs React Native
  return googleCall(action, params) as Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }>;
}

/** The file's contents; made again from the saved report when the app was restarted since. */
async function bytesOf(file: ReportFile, spec: ReportSpec, native: ReturnType<NonNullable<ReportDeps["native"]>>, now: Date): Promise<string> {
  if (file.base64) return file.base64;
  if (file.format === "pdf") {
    if (!native) throw new Error("this version of Diablo cannot make PDFs");
    return native.renderReportPdf(JSON.stringify(specToPdfJson(spec)));
  }
  return toBase64(file.format === "xlsx" ? specToXlsx(spec, now) : csvBytes(spec));
}

function pick(files: ReportFile[], f: unknown): ReportFile | null {
  const want = typeof f === "string" && (FORMATS as string[]).includes(f) ? (f as ReportFormat) : null;
  return (want ? files.find((x) => x.format === want) : files[0]) ?? null;
}

export async function runReportTool(name: string, a: Args, confirm: Confirm, deps: ReportDeps = {}): Promise<ReportOutcome> {
  const native = (deps.native ?? nativeMedia)();
  const now = deps.now ? deps.now() : new Date();

  if (name === "report_create") {
    const title = String(a.title ?? "").trim();
    if (!title) return fail("Give the report a title.");
    const formatArg = String(a.format ?? "pdf");
    const formats: ReportFormat[] = formatArg === "all" ? FORMATS : (FORMATS as string[]).includes(formatArg) ? [formatArg as ReportFormat] : ["pdf"];
    const offers = (deps.offers ?? researchStore.get)();
    const useTable = a.source === "table" || (a.source !== "results" && !offers.length && (a.rows !== undefined));
    const summary = String(a.summary ?? "").split(/\n+/).map((s) => s.trim()).filter(Boolean);
    const createdAt = now.toISOString();
    let spec: ReportSpec;
    if (useTable) {
      let rows: (string | number)[][] | undefined;
      if (a.rows !== undefined) {
        const p = parseRows(String(a.rows));
        if (!p.ok) return fail(p.error);
        rows = p.rows;
      }
      let columns: string[] | undefined;
      if (a.columns !== undefined) {
        try {
          const c = JSON.parse(String(a.columns));
          if (Array.isArray(c)) columns = c.map((x) => String(x));
        } catch {
          return fail("The column names must be a JSON list of names.");
        }
      }
      if (!rows?.length && !summary.length) return fail("There is nothing to put in the report yet. Give columns and rows, or a summary.");
      spec = reportFromRows({ title, columns, rows, paragraphs: summary, createdAt });
    } else {
      if (!offers.length) return fail("No prices have been collected yet. Compare prices first, or give the columns and rows for the report.");
      spec = reportFromOffers(offers, { title, summary, createdAt });
    }
    const labels = formats.map((f) => FORMAT_INFO[f].label).join(", ");
    if (!(await confirm(`Make the report “${spec.title}” as ${labels} and save it in ${FOLDER}?`))) return declined("make the report");

    const made: ReportFile[] = [];
    const problems: string[] = [];
    for (const f of formats) {
      const info = FORMAT_INFO[f];
      const name = fileName(spec.title, info.ext, createdAt);
      try {
        let base64: string;
        if (f === "pdf") {
          if (!native) throw new Error("this version of Diablo cannot make PDFs");
          base64 = await native.renderReportPdf(JSON.stringify(specToPdfJson(spec)));
          if (!base64) throw new Error("the PDF came back empty");
        } else {
          base64 = toBase64(f === "xlsx" ? specToXlsx(spec, now) : csvBytes(spec));
        }
        let uri: string | null = null;
        let path: string | null = null;
        if (native) {
          try {
            const saved = await native.saveFile(name, info.mime, base64);
            uri = saved.uri;
            path = saved.path;
          } catch (e) {
            problems.push(`${info.label} was made but could not be saved to Downloads (${e instanceof Error ? e.message : "unknown reason"})`);
          }
        }
        made.push({ format: f, name, mime: info.mime, base64, uri, path });
      } catch (e) {
        problems.push(`${info.label} failed: ${e instanceof Error ? e.message : "unknown reason"}`);
      }
    }
    if (!made.length) return fail(`The report could not be made. ${problems.join(". ")}.`);
    reportStore.set(spec, made);
    const saved = made.filter((m) => m.uri);
    return {
      ok: true,
      summary: `Made ${made.map((m) => FORMAT_INFO[m.format].label).join(", ")} report${problems.length ? " (some failed)" : ""}`,
      result: {
        files: made.map((m) => ({ format: m.format, name: m.name, saved: Boolean(m.uri) })),
        folder: saved.length ? FOLDER : null,
        problems,
        preview: specToText(spec, 5),
        note: "Tell the user what was made and where it is saved, and mention any problems plainly. Offer to open it, share it, or send it to Google.",
      },
    };
  }

  const cur = reportStore.get();
  if (!cur) return fail("No report has been made yet. Ask for one first.");

  if (name === "report_open") {
    const file = pick(cur.files, a.format);
    if (!file) return fail("That format was not made.");
    if (!native || !file.uri) return fail(file.path ? "I could not open the file. It is saved in Downloads/Diablo Reports." : "The file was not saved on this phone, so it cannot be opened.");
    const share = a.action === "share";
    const okay = share ? native.shareUri(file.uri, file.mime, file.name) : native.openUri(file.uri, file.mime);
    if (!okay) return fail(share ? "The share sheet could not be opened." : "No app on this phone can open that kind of file. It is saved in Downloads/Diablo Reports.");
    return { ok: true, summary: share ? `Sharing ${file.name}` : `Opened ${file.name}`, result: { name: file.name } };
  }

  if (name === "report_to_google") {
    const google = deps.google ?? defaultGoogle;
    if (a.target === "sheet") {
      const rows = sheetRows(cur.spec);
      if (!(await confirm(`Create a Google Sheet called “${cur.spec.title}” with ${rows.length} rows?`))) return declined("create the sheet");
      const r = await google("sheets.create", { title: cur.spec.title, rows });
      return r.ok ? { ok: true, summary: `Created the Sheet “${cur.spec.title.slice(0, 40)}”`, result: r.data } : fail(r.error);
    }
    const file = pick(cur.files, a.format ?? "pdf");
    if (!file) return fail("That format was not made.");
    if (!(await confirm(`Upload “${file.name}” to the Drive folder “Diablo reports”?`))) return declined("upload the file");
    let base64: string;
    try {
      base64 = await bytesOf(file, cur.spec, native, now);
    } catch (e) {
      return fail(`I could not prepare the file (${e instanceof Error ? e.message : "unknown reason"}).`);
    }
    const r = await google("drive.upload", { name: file.name, base64, folder: "Diablo reports", mime: file.mime });
    return r.ok ? { ok: true, summary: `Uploaded ${file.name} to Drive`, result: r.data } : fail(r.error);
  }
  return fail("Unknown report action.");
}
