/** Diablo writes its own reports and weekly ideas as notes, then tells the person the title. */
import { guessLine } from "./anticipate";
import { usualLines } from "./screen-use";
import { IDEAS_EVERY_MS, REPORT_NOTEBOOK, findingsNote, ideasFrom, ideasNote, ideasPrompt, noteAnnouncement, parseIdeas, type Signals } from "../shared/reports";
import type { Finding } from "../shared/self-review";
import { announce } from "./announce";
import { brainStats } from "./brain";
import { chatWithFailover } from "./failover";
import { loadLessons } from "./corrections";
import { lastBackup } from "./memory-box";
import { aloneSummary } from "./intent";
import { loadPhraseGaps, loadPhraseStats } from "./phrase-study";
import { loadRuntimes } from "./providers-store";
import { loadFindings } from "./self-review";
import { loadSettings } from "./settings";
import { addNote, kv } from "./storage";

const LAST = "diablo.ideas.last.v1";
const IDEAS = "diablo.ideas.v1";

const count = async (key: string): Promise<number> => { try { const v = JSON.parse((await kv.getItem(key)) ?? "[]") as unknown; return Array.isArray(v) ? v.length : 0; } catch { return 0; } };

/** Saves a report as a note in the "Diablo reports" notebook and says so in the chat. */
export async function reportAsNote(title: string, text: string): Promise<string | null> {
  try {
    await addNote(kv, text, title, { notebook: REPORT_NOTEBOOK });
    const said = noteAnnouncement(title);
    announce(said);
    return said;
  } catch { return null; }
}

export async function reportFindings(found: Finding[]): Promise<string | null> {
  if (!found.length) return null;
  const n = findingsNote(found, new Date());
  return reportAsNote(n.title, n.text);
}

export async function signals(): Promise<Signals> {
  const stats = await loadPhraseStats();
  const last = await lastBackup();
  return {
    gaps: await loadPhraseGaps(), lessons: await loadLessons(kv), findings: await loadFindings(),
    practised: stats.practised, right: stats.right, learned: stats.learned,
    facts: (await brainStats()).total, habits: Math.floor((await count("diablo.habits.events.v1")) / 10), routines: await count("diablo.routines.v1"),
    usual: await usualLines(), guess: [await guessLine(), await aloneSummary()].filter(Boolean).join(" ") || null,
    backupAgeDays: last ? Math.floor((Date.now() - last) / 86_400_000) : null,
  };
}

/** About once a week: ideas from Diablo's own numbers plus three from an AI helper, written as a note. */
export async function runWeeklyIdeas(force = false): Promise<boolean> {
  try {
    const last = Number(await kv.getItem(LAST)) || 0;
    if (!force && last && Date.now() - last < IDEAS_EVERY_MS) return false;
    if (!last && !force) { await kv.setItem(LAST, String(Date.now() - IDEAS_EVERY_MS + 2 * 86_400_000)); return false; } // first note comes after two days of use
    const s = await signals();
    let extra: string[] = [];
    const runtimes = await loadRuntimes(await loadSettings(kv));
    if (runtimes.length) {
      try {
        const { result } = await chatWithFailover({ messages: [{ role: "user", content: ideasPrompt(s) }], context: { timezone: undefined, allowedTools: [] } }, { providers: [runtimes[0]], defaultId: runtimes[0].id, autoSwitch: false });
        if (result.type === "final") extra = parseIdeas(result.text);
      } catch { /* the note still has Diablo's own ideas */ }
    }
    try { extra = [...extra, ...(await (await import("./taught-skills")).takeRequests())]; } catch { /* optional */ }
    const ideas = ideasFrom(s);
    await kv.setItem(IDEAS, JSON.stringify(ideas));
    const n = ideasNote(ideas, extra, s, new Date());
    await kv.setItem(LAST, String(Date.now()));
    return (await reportAsNote(n.title, n.text)) !== null;
  } catch { return false; }
}
