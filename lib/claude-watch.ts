/**
 * Once a day Diablo reads Claude's public pages from a fixed list, counts which abilities they talk about (keywords only,
 * nothing from a page is given to an AI or run), picks gaps from its own list and tries to make a skill for them.
 * Once a week it writes the Diablo-vs-Claude scorecard as a note. Only public pages are fetched; nothing private is sent.
 */
import { addMentions, DAY, emptyWatch, isScorecardCommand, pickGaps, scan, scorecardText, WATCH_SITES, watchAllowed, type WatchState } from "../shared/scorecard";
import { logActivity } from "./activity";
import { announce } from "./announce";
import { reportAsNote } from "./reports";
import { kv } from "./storage";
import { loadSkills, makeSkill } from "./taught-skills";

const KEY = "diablo.claudewatch.v1";
const WEEKLY = "diablo.scorecard.last.v1";
let running = false;

const load = async (): Promise<WatchState> => { try { return { ...emptyWatch(), ...(JSON.parse((await kv.getItem(KEY)) ?? "{}") as Partial<WatchState>) }; } catch { return emptyWatch(); } };
const filledAbilities = async (): Promise<string[]> => (await loadSkills()).filter((s) => s.for && !s.off && (s.allowed !== false)).map((s) => s.for as string);

async function page(url: string): Promise<string> {
  if (!watchAllowed(url)) return "";
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 10_000);
  try { const r = await fetch(url, { signal: ctl.signal }); return r.ok ? (await r.text()).slice(0, 400_000) : ""; } catch { return ""; } finally { clearTimeout(timer); }
}

/** The daily look. Quiet when it finds nothing; one chat line when it made something. */
export async function runClaudeWatch(force = false): Promise<boolean> {
  if (running) return false;
  running = true;
  try {
    const st = await load();
    if (!force && Date.now() - st.last < DAY) return false;
    let seen = st.seen;
    let got = 0;
    for (const u of WATCH_SITES) { const html = await page(u); if (html) { seen = addMentions(seen, scan(html)); got++; } }
    // Old counts fade so recent news counts most.
    seen = Object.fromEntries(Object.entries(seen).map(([k, v]) => [k, Math.ceil(v * 0.9)]));
    const next: WatchState = { ...st, last: Date.now(), seen };
    await kv.setItem(KEY, JSON.stringify(next));
    if (!got) return false;
    const made: string[] = [];
    for (const gap of pickGaps(seen, st.tried, await filledAbilities(), Date.now(), 1)) {
      next.tried[gap.id] = Date.now();
      const said = await makeSkill(gap.fill as string, gap.id);
      made.push(`${gap.name}: ${said}`);
    }
    await kv.setItem(KEY, JSON.stringify(next));
    void logActivity({ tool: "claude-watch", cat: "ai", summary: `Read Claude's public pages (${got} of ${WATCH_SITES.length})${made.length ? " and tried a new skill" : ""}` });
    if (made.length) announce(`I looked at Claude's public pages today and tried to close a gap. ${made.join(" ")}`);
    await weeklyScorecard(next);
    return true;
  } catch { return false; } finally { running = false; }
}

async function weeklyScorecard(st: WatchState): Promise<void> {
  try {
    const last = Number(await kv.getItem(WEEKLY)) || 0;
    if (Date.now() - last < 7 * DAY) return;
    await kv.setItem(WEEKLY, String(Date.now()));
    await reportAsNote("Diablo and Claude: weekly scorecard", scorecardText(await filledAbilities(), st.seen));
  } catch { /* ignore */ }
}

/** "scorecard", "how do you compare to Claude". Null for other sentences. */
export async function scorecardReply(text: string): Promise<string | null> {
  if (!isScorecardCommand(text)) return null;
  return scorecardText(await filledAbilities(), (await load()).seen);
}
