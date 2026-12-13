/** Runs copy, move and zip as background jobs on the phone, with progress, cancel and the replace/skip/keep-both choice. */
import { nativeJson } from "./phone-control";
import { callAsync, recordOp, syncIndex } from "./files-api";
import { jobSummary, type JobKind, type JobResult, type JobStatus, type Policy } from "../shared/file-jobs";

export type JobHandle = { cancel: () => void; done: Promise<{ ok: boolean; text: string; result: JobResult; id: string }> };

export async function findConflicts(paths: string[], dest: string, move: boolean): Promise<string[]> {
  const r = await callAsync("jobConflicts", JSON.stringify(paths), dest, move);
  return r.ok ? ((r.data?.names ?? []) as string[]) : [];
}

/** Starts a job and polls it about three times a second. `onProgress` is called with each new status. */
export function runJob(kind: JobKind, paths: string[], dest: string, policy: Policy, onProgress: (s: JobStatus) => void, name = ""): JobHandle {
  let id = "";
  let wantCancel = false;
  const done = (async () => {
    const start = await callAsync("jobStart", kind, JSON.stringify(paths), dest, policy, name);
    if (!start.ok) return { ok: false, text: start.error ?? "That did not work.", result: { error: start.error }, id: "" };
    id = String(start.data?.id ?? "");
    if (wantCancel) nativeJson("jobCancel", id);
    for (let i = 0; i < 60 * 60 * 3; i++) {
      const st = nativeJson("jobStatus", id);
      if (!st.ok) return { ok: false, text: st.error ?? "The job was lost.", result: { error: st.error }, id };
      const s = st.data as unknown as JobStatus & { result?: JobResult };
      onProgress(s);
      if (s.state !== "running") {
        nativeJson("jobClear", id);
        const result = (s.result ?? {}) as JobResult;
        const ok = s.state !== "failed" && !result.error;
        if (ok && kind !== "zip") {
          const pairs = result.done ?? [];
          if (pairs.length) {
            await recordOp(kind, pairs, result.failed?.length ?? 0);
            syncIndex(pairs.flatMap((p) => (kind === "move" ? [p[0], p[1]] : [p[1]])));
          }
        } else if (ok && kind === "zip" && result.path) {
          await recordOp("zip", [[paths[0] ?? "", result.path]], 0);
          syncIndex([result.path]);
        }
        return { ok, text: jobSummary(kind, result, kind === "zip" ? "" : dest), result, id };
      }
      await new Promise((r) => setTimeout(r, 330));
    }
    return { ok: false, text: "That is taking too long, so I stopped watching it.", result: {}, id };
  })();
  return {
    cancel: () => {
      wantCancel = true;
      if (id) nativeJson("jobCancel", id);
    },
    done,
  };
}
