/** Words and decisions for copy, move and zip jobs: pure logic, tested in Node. */
import { formatBytes } from "./phone-format";

export type JobKind = "copy" | "move" | "zip";
export type Policy = "keep" | "skip" | "replace";

export type JobStatus = {
  state: "running" | "done" | "cancelled" | "failed";
  kind: JobKind | "unzip";
  total: number;
  done: number;
  files: number;
  current: string;
};

export function percent(s: Pick<JobStatus, "total" | "done">): number {
  if (!s.total || s.total <= 0) return 0;
  return Math.max(0, Math.min(100, Math.floor((s.done / s.total) * 100)));
}

const VERB: Record<JobKind | "unzip", string> = { copy: "Copying", move: "Moving", zip: "Zipping", unzip: "Unzipping" };

/** "Copying · 45% · 120 MB of 260 MB · photo.jpg" */
export function progressLine(s: JobStatus): string {
  const parts = [VERB[s.kind]];
  if (s.total > 0) parts.push(`${percent(s)}%`, `${formatBytes(Math.min(s.done, s.total))} of ${formatBytes(s.total)}`);
  if (s.current) parts.push(s.current);
  return parts.join(" · ");
}

/** The question shown when the destination already has files with the same names. */
export function conflictText(names: string[], kind: "copy" | "move"): { title: string; message: string } {
  const n = names.length;
  const shown = names.slice(0, 3).map((x) => `“${x}”`).join(", ");
  const more = n > 3 ? ` and ${n - 3} more` : "";
  return {
    title: n === 1 ? "That name is already there" : `${n} names are already there`,
    message: `${shown}${more} ${n === 1 ? "is" : "are"} already in this folder. What should happen to ${n === 1 ? "it" : "them"}? “Replace” puts the old ${n === 1 ? "file" : "files"} in the recycle folder first, so Undo can bring ${n === 1 ? "it" : "them"} back. (${kind === "copy" ? "Copying" : "Moving"} the rest goes ahead either way.)`,
  };
}

export type JobResult = { done?: [string, string][]; failed?: { path: string; why: string }[]; skipped?: number; cancelled?: boolean; path?: string; files?: number; error?: string };

/** One honest sentence saying what happened. */
export function jobSummary(kind: JobKind, r: JobResult, destFolder = ""): string {
  if (r.error) return r.error;
  if (kind === "zip") {
    if (r.cancelled) return "Cancelled. No zip was made.";
    const f = r.files ?? 0;
    return `Made “${(r.path ?? "").split("/").pop()}” with ${f} file${f === 1 ? "" : "s"}.`;
  }
  const done = r.done?.length ?? 0;
  const failed = r.failed?.length ?? 0;
  const skipped = r.skipped ?? 0;
  const verb = kind === "copy" ? "Copied" : "Moved";
  const where = destFolder ? ` to ${destFolder}` : " to the top of the phone";
  const tail = [failed ? `${failed} could not be ${kind === "copy" ? "copied" : "moved"}` : "", skipped ? `${skipped} skipped` : ""].filter(Boolean).join("; ");
  if (r.cancelled) return `Cancelled. ${done ? `${verb} ${done} item${done === 1 ? "" : "s"}${where} before stopping.` : "Nothing was changed."}${tail ? ` ${tail}.` : ""}`;
  if (done === 0 && failed === 0 && skipped === 0) return "Nothing matched, so nothing was done.";
  return `${verb} ${done} item${done === 1 ? "" : "s"}${where}.${tail ? ` ${tail}.` : ""}`;
}
