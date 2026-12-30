/** Skills Diablo learned or made (see shared/taught-skills.ts): stored on the phone, shared between your own devices, run through the normal chat path. */
import { envAt, findByName, matchSkill, MAX_FAILS, MAX_SKILLS, parseMade, parseSkillCmd, plan, riskOf, describeSkill, type Skill } from "../shared/taught-skills";
import { skillKey } from "../shared/taught-skills";
import { runWeb } from "./web-skills";
import { addStarter, isStarterCmd, makePromptWithCookbook, starterReply } from "../shared/starter-skills";
import { logActivity } from "./activity";
import { loadGone, saveGone } from "./brain-routines";
import { chatWithFailover } from "./failover";
import { loadRuntimes } from "./providers-store";
import { loadSettings } from "./settings";
import { kv } from "./storage";
import { reportError } from "./report-error";

const SKILLS = "diablo.skills.taught.v1";
const AIDAY = "diablo.skills.ai.v1";
const REQUESTS = "diablo.skillrequests.v1";
const DAILY_AI_CAP = 3;

export async function loadSkills(): Promise<Skill[]> {
  try { const v = JSON.parse((await kv.getItem(SKILLS)) ?? "[]") as unknown; return Array.isArray(v) ? (v as Skill[]).filter((s) => s && typeof s.id === "string" && Array.isArray(s.steps)) : []; } catch { return []; }
}
/** Saves the list; one that disappeared is remembered as removed so other devices do not bring it back. */
export async function saveSkills(list: Skill[]): Promise<void> {
  try {
    const left = new Set(list.map((s) => s.id));
    const dropped = (await loadSkills()).map((s) => s.id).filter((k) => !left.has(k));
    const gone = [...new Set([...(await loadGone()), ...dropped])].filter((k) => !left.has(k));
    await saveGone(gone);
    await kv.setItem(SKILLS, JSON.stringify(list.slice(-MAX_SKILLS)));
  } catch { /* best effort */ }
}
/** Keeps a list that came from another device (already checked) without marking anything as removed. */
export async function storeSkills(list: Skill[]): Promise<void> { try { await kv.setItem(SKILLS, JSON.stringify(list.slice(-MAX_SKILLS))); } catch (e) { reportError("taught-skills", e); /* best effort */ } }

/** A failed run counts; three in a row pause the skill by itself. */
export async function noteSkillRun(id: string, ok: boolean): Promise<void> {
  const list = await loadSkills();
  const s = list.find((x) => x.id === id);
  if (!s) return;
  s.fails = ok ? 0 : (s.fails ?? 0) + 1;
  if ((s.fails ?? 0) >= MAX_FAILS) { s.off = true; void logActivity({ tool: "skill", cat: "other", summary: `Paused the skill “${s.name}” after ${MAX_FAILS} failed runs` }); }
  await kv.setItem(SKILLS, JSON.stringify(list));
}

export async function addRequest(text: string): Promise<void> {
  try { const cur = JSON.parse((await kv.getItem(REQUESTS)) ?? "[]") as string[]; if (!cur.includes(text)) await kv.setItem(REQUESTS, JSON.stringify([...cur, text].slice(-30))); } catch (e) { reportError("taught-skills", e); /* ignore */ }
}
/** Things Diablo could not do with skills alone, for the weekly ideas note. Emptied once read. */
export async function takeRequests(): Promise<string[]> {
  try { const cur = JSON.parse((await kv.getItem(REQUESTS)) ?? "[]") as string[]; if (cur.length) await kv.setItem(REQUESTS, "[]"); return cur.map((t) => `Needs new app code: ${t}`); } catch { return []; }
}

/** Asks an AI to write a skill. At most three AI calls a day for this; the result must pass the fixed rules and the scratch trial. */
export async function makeSkill(what: string, forAbility?: string): Promise<string> {
  const today = new Date().toISOString().slice(0, 10);
  let used = { day: today, n: 0 };
  try { const v = JSON.parse((await kv.getItem(AIDAY)) ?? "{}") as typeof used; if (v.day === today) used = v; } catch { /* new day */ }
  if (used.n >= DAILY_AI_CAP) return "I have already made enough skills with the AI today. Ask me again tomorrow.";
  const runtimes = await loadRuntimes(await loadSettings(kv));
  if (!runtimes.length) return "I need an AI key to write a new skill. Add one in Settings first.";
  used.n++; await kv.setItem(AIDAY, JSON.stringify(used));
  const have = (await loadSkills()).map((x) => x.name);
  let reply = "";
  try {
    const { result } = await chatWithFailover({ messages: [{ role: "user", content: makePromptWithCookbook(what, have) }], context: { timezone: undefined, allowedTools: [] } }, { providers: [runtimes[0]], defaultId: runtimes[0].id, autoSwitch: false });
    if (result.type === "final") reply = result.text;
  } catch { return "I could not reach the AI just now. Try again later."; }
  const made = parseMade(reply);
  if ("needsCode" in made) { await addRequest(made.needsCode); return `That needs something new in the app itself, which I cannot build alone. I put it on the list for your weekly ideas note: ${made.needsCode}.`; }
  if ("error" in made) return `I tried, but it did not work out (${made.error}). Nothing was saved.`;
  const list = await loadSkills();
  const s = made.skill;
  if (list.some((x) => x.id === s.id)) return `I already have a skill called “${s.name}”.`;
  const risky = riskOf(s) === "ask";
  await saveSkills([...list, { ...s, allowed: !risky, at: Date.now(), ...(forAbility ? { for: forAbility } : {}) }]);
  void logActivity({ tool: "skill", cat: "other", summary: `Made the skill “${s.name}”${risky ? " (waiting for your yes)" : ""}` });
  return risky
    ? `I made a skill “${s.name}”, but it sends, deletes or changes things, so I will not use it until you say “allow ${s.name}”. ${describeSkill(s)}`
    : `I made a new skill: ${describeSkill(s)}. It only reads things, so it is switched on. Say “delete ${s.name}” if you do not want it.`;
}

/** "Add the starter skills": adds the ready-made pack (never one you deleted, never twice). */
export async function addStarterSkills(): Promise<string> {
  const r = addStarter(await loadSkills(), await loadGone());
  if (r.added.length) {
    await saveSkills(r.list);
    void logActivity({ tool: "skill", cat: "other", summary: `Added ${r.added.length} starter skills` });
  }
  return starterReply(r);
}

export type SkillResult = { reply: string; run?: string[]; skill?: string };
/** Commands about skills, and running one by its phrase. Null when the sentence is about something else. */
export async function skillCommand(text: string): Promise<SkillResult | null> {
  try {
    if (isStarterCmd(text)) return { reply: await addStarterSkills() };
    const cmd = parseSkillCmd(text);
    const list = await loadSkills();
    if (cmd) {
      if (cmd.kind === "list") return { reply: list.length ? `Skills I learned or made:\n${list.map((s) => `• ${describeSkill(s)}`).join("\n")}` : "I have not learned or made any skills of my own yet. Say “teach yourself to …” and I will try." };
      if (cmd.kind === "make") return { reply: await makeSkill(cmd.what) };
      const s = findByName(list, cmd.name);
      if (!s) return null;
      if (cmd.kind === "delete") { await saveSkills(list.filter((x) => x.id !== s.id)); return { reply: `Deleted “${s.name}”.` }; }
      if (cmd.kind === "allow") { await storeSkills(list.map((x) => (x.id === s.id ? { ...x, allowed: true, off: false, fails: 0 } : x))); return { reply: `Allowed “${s.name}”. It will still ask before it sends, deletes or calls.` }; }
      await storeSkills(list.map((x) => (x.id === s.id ? { ...x, off: cmd.kind === "pause", fails: 0 } : x)));
      return { reply: cmd.kind === "pause" ? `Paused “${s.name}”.` : `“${s.name}” is on again.` };
    }
    const s = matchSkill(text, list);
    if (!s) return null;
    const p = plan(s.steps, envAt(new Date()));
    const says = p.actions.filter((a) => a.t === "say").map((a) => a.text);
    const run = p.actions.filter((a) => a.t === "do").map((a) => a.text);
    // Web lookups: the answers are shown, never run as commands.
    for (const a of p.actions.filter((x) => x.t === "web")) says.push(await runWeb(a.service!, a.text));
    void logActivity({ tool: "skill", cat: "other", summary: `Ran the skill “${s.name}”` });
    return { reply: [`Running “${s.name}”.`, ...says].join("\n"), run, skill: s.id };
  } catch { return null; }
}
export { skillKey };
