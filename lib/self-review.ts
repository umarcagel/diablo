/** Screenshot self-review wiring: finds screenshots of Diablo on the phone, asks the AI to look, keeps a bug report. */
import * as FileSystem from "expo-file-system/legacy";

import { addFinding, isOwnShot, MAX_IMAGE_BYTES, MAX_PER_RUN, parseFindings, parseReview, reportText, reviewDue, reviewPrompt, type Finding } from "../shared/self-review";
import { isSensitive, parseShots } from "../shared/screenshots";
import { directStep } from "./direct";
import { nativeBool, nativeJson } from "./phone-control";
import { loadSettings } from "./settings";
import { kv } from "./storage";
import { shotsEnabled } from "./inbox";
import { reportError } from "./report-error";

const FINDINGS = "diablo.selfreview.findings.v1";
const SEEN = "diablo.selfreview.seen.v1";
const LAST = "diablo.selfreview.last.v1";

export const loadFindings = async (): Promise<Finding[]> => { try { return parseFindings(await kv.getItem(FINDINGS)); } catch { return []; } };
export const clearFindings = async (): Promise<void> => { try { await kv.setItem(FINDINGS, "[]"); } catch (e) { reportError("self-review", e); /* ignore */ } };
export const bugReport = async (version = ""): Promise<string> => reportText(await loadFindings(), version);

/** Looks at up to three new screenshots of Diablo. Returns the new findings (possibly none), or null when it could not run. */
export async function runSelfReview(force = false): Promise<{ looked: number; found: Finding[] } | null> {
  try {
    const now = Date.now();
    const last = Number(await kv.getItem(LAST)) || 0;
    if (!force && !reviewDue(last, now)) return null;
    if (!(await shotsEnabled(kv)) || !nativeBool("hasAllFiles")) return null;
    let seen: string[] = [];
    try { const v = JSON.parse((await kv.getItem(SEEN)) ?? "[]"); if (Array.isArray(v)) seen = v; } catch { /* start fresh */ }
    const r = nativeJson("indexRecentText", "screenshot", now - 14 * 86_400_000, 80);
    if (!r.ok) return null;
    const mine = parseShots(JSON.stringify(r.data ?? {})).filter((s) => isOwnShot(s.path) && !seen.includes(s.path) && !isSensitive(s.text)).slice(0, MAX_PER_RUN);
    const settings = await loadSettings(kv);
    const found: Finding[] = [];
    let looked = 0;
    let list = await loadFindings();
    for (const s of mine) {
      const uri = s.path.startsWith("file://") ? s.path : `file://${s.path}`;
      const info = await FileSystem.getInfoAsync(uri).catch(() => null);
      if (!info || !info.exists || (info.size ?? 0) > MAX_IMAGE_BYTES) { seen.push(s.path); continue; }
      const data = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
      const mime = /\.png$/i.test(s.path) ? "image/png" : /\.webp$/i.test(s.path) ? "image/webp" : "image/jpeg";
      const out = await directStep({ messages: [{ role: "user", content: reviewPrompt(), attachments: [{ kind: "image", name: "screenshot", mime, data }] }], context: { allowedTools: [] } }, settings);
      if (!out) return looked ? { looked, found } : null; // no AI key: try again another day
      looked++;
      seen.push(s.path);
      if (out.type === "final") {
        const f = parseReview(out.text, s.path, now);
        if (f) { list = addFinding(list, f); found.push(f); }
      }
    }
    await kv.setItem(FINDINGS, JSON.stringify(list));
    await kv.setItem(SEEN, JSON.stringify(seen.slice(-200)));
    await kv.setItem(LAST, String(now));
    return { looked, found };
  } catch { return null; }
}
