/**
 * Skills Diablo learns or writes for itself, as plain data: trigger phrases plus steps. No code ever travels.
 * Steps are sentences Diablo already understands, run one after another through the normal chat path, so anything that
 * sends, deletes or calls still asks first. A small script language (variables, if, repeat) is planned here, without
 * running anything: planning is pure, bounded and testable.
 * Safety is by fixed rules (riskOf), never by asking an AI whether something is safe.
 */
import { dice, words } from "./recipes";
import { goodPhrase } from "./intent";
import { plainQuery, SERVICES, type Service } from "./web-skills";

export type Cond = { var: string; op: "is" | "not" | "over" | "under"; value: number | string };
export type Op =
  | { do: string } | { say: string } | { web: Service; q: string } | { set: string; to: number | string } | { add: string; by: number }
  | { if: Cond; then: Op[]; else?: Op[] } | { repeat: number; do: Op[] } | { stop: true };
export type Skill = { id: string; name: string; say: string[]; steps: Op[]; made: "you" | "device" | "diablo"; for?: string; from?: string; at: number; off?: boolean; allowed?: boolean; fails?: number };
export type Tier = "free" | "ask";

export const MAX_SKILLS = 1_000_000, MAX_ACTIONS = 20, MAX_EVAL = 300, MAX_DEPTH = 3, MAX_REPEAT = 5, MAX_FAILS = 3, MAX_WEB = 3;
const plain = (s: unknown, max = 120): s is string => typeof s === "string" && s.length >= 2 && s.length <= max && /^[A-Za-z0-9' ,?.:!{}-]+$/.test(s);
const varName = (s: unknown): s is string => typeof s === "string" && /^[a-z][a-z0-9]{0,11}$/.test(s);
export const skillKey = (name: string): string => `s-${String(name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 26)}`;

/** Words that make a step need the person's yes. Reversible, read-only steps are everything else. */
const RISKY = /\b(send|text|sms|message|email|mail|call|dial|ring|share|post|upload|delete|remove|erase|wipe|clear|empty|uninstall|pay|buy|purchase|transfer|order|book|shut|restart|reboot|lock|format|reset|overwrite|replace|move|rename|install)\b/i;
/** Words that are never allowed in a skill at all. */
const NEVER = /\b(private|password|passwords|passcode|pin|secret|card|cvv|otp|token|key|keys|login)\b/i;

export const doTexts = (ops: Op[]): string[] => ops.flatMap((o) => ("do" in o && typeof o.do === "string" ? [o.do] : "if" in o ? [...doTexts(o.then), ...doTexts(o.else ?? [])] : "repeat" in o ? doTexts(o.do) : []));
export const hasWork = (ops: Op[]): boolean => ops.some((o) => "do" in o && typeof o.do === "string" || "web" in o || ("if" in o && (hasWork(o.then) || hasWork(o.else ?? []))) || ("repeat" in o && hasWork(o.do)));
export const riskOf = (s: Pick<Skill, "steps">): Tier => (doTexts(s.steps).some((t) => RISKY.test(t)) ? "ask" : "free");

function cleanOps(raw: unknown, depth: number, budget: { n: number }): Op[] | null {
  if (!Array.isArray(raw) || depth > MAX_DEPTH) return null;
  const out: Op[] = [];
  for (const o of raw.slice(0, 20) as Array<Record<string, unknown>>) {
    if (++budget.n > 40 || !o || typeof o !== "object") return null;
    if ("do" in o && !("repeat" in o)) { if (!plain(o.do) || NEVER.test(o.do)) return null; out.push({ do: o.do.trim() }); }
    else if ("web" in o) { if (!SERVICES.includes(o.web as Service) || !plainQuery(o.q) || NEVER.test(o.q)) return null; out.push({ web: o.web as Service, q: String(o.q).trim() }); }
    else if ("say" in o) { if (!plain(o.say, 200) || NEVER.test(o.say)) return null; out.push({ say: o.say.trim() }); }
    else if ("set" in o) { if (!varName(o.set) || !(typeof o.to === "number" || plain(o.to, 30))) return null; out.push({ set: o.set, to: o.to as number | string }); }
    else if ("add" in o) { if (!varName(o.add) || typeof o.by !== "number" || Math.abs(o.by) > 1000) return null; out.push({ add: o.add, by: o.by }); }
    else if ("if" in o) {
      const c = o.if as Cond; const t = cleanOps(o.then, depth + 1, budget); const e = o.else === undefined ? [] : cleanOps(o.else, depth + 1, budget);
      if (!c || !varName(c.var) || !["is", "not", "over", "under"].includes(c.op) || !(typeof c.value === "number" || plain(c.value, 30)) || !t || !e) return null;
      out.push({ if: { var: c.var, op: c.op, value: c.value }, then: t, ...(e.length ? { else: e } : {}) });
    } else if ("repeat" in o) {
      const n = Number(o.repeat); const b = cleanOps(o.do, depth + 1, budget);
      if (!Number.isInteger(n) || n < 1 || n > MAX_REPEAT || !b) return null;
      out.push({ repeat: n, do: b });
    } else if ("stop" in o) out.push({ stop: true });
    else return null;
  }
  return out;
}

/** One skill reduced to what is safe, or null when anything in it is not allowed. */
export function parseSkill(raw: unknown, made: Skill["made"] = "device", from?: string): Skill | null {
  const x = raw as Partial<Skill>;
  if (!x || typeof x.name !== "string" || !/^[A-Za-z0-9' ]{3,40}$/.test(x.name) || NEVER.test(x.name)) return null;
  const say = (Array.isArray(x.say) ? x.say : []).filter((p): p is string => typeof p === "string" && goodPhrase(p) && !NEVER.test(p)).slice(0, 6);
  const steps = cleanOps(x.steps, 1, { n: 0 });
  if (!say.length || !steps || !steps.length || !hasWork(steps)) return null;
  const k = skillKey(x.name);
  return { id: k, name: x.name.trim(), say, steps, made, ...(from ? { from } : {}), ...(typeof x.for === "string" && /^[a-z]{2,20}$/.test(x.for) ? { for: x.for } : {}), at: Number(x.at) || 0 };
}
export const parseSkills = (raw: unknown, made: Skill["made"] = "device", from?: string): Skill[] =>
  (Array.isArray(raw) ? raw.slice(0, MAX_SKILLS) : []).map((s) => parseSkill(s, made, from)).filter((s): s is Skill => !!s);

// ------------------------------------------------------------------ planning
export type Action = { t: "do" | "say" | "web"; text: string; service?: Service };
export type Plan = { actions: Action[]; error?: string };
export type Env = Record<string, number | string>;

/** The facts a script may look at: the time and the day. Nothing private. */
export const envAt = (d: Date): Env => ({ hour: d.getHours(), minute: d.getMinutes(), weekday: ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][d.getDay()], weekend: d.getDay() === 0 || d.getDay() === 6 ? "yes" : "no", day: d.getDate() });
const test = (c: Cond, env: Env): boolean => {
  const v = env[c.var]; const w = c.value;
  if (c.op === "is") return String(v) === String(w);
  if (c.op === "not") return String(v) !== String(w);
  const a = Number(v), b = Number(w);
  return Number.isFinite(a) && Number.isFinite(b) && (c.op === "over" ? a > b : a < b);
};
const fill = (t: string, env: Env): string => t.replace(/\{([a-z][a-z0-9]*)\}/g, (_, k: string) => String(env[k] ?? "").replace(/[^A-Za-z0-9 ]/g, ""));

/** Turns a skill into the list of things to do now. Never runs anything; stops at the limits. */
export function plan(steps: Op[], env0: Env): Plan {
  const env: Env = { ...env0 };
  const actions: Action[] = [];
  let evals = 0; let stopped = false; let error: string | undefined;
  const go = (ops: Op[]): void => {
    for (const o of ops) {
      if (stopped || error) return;
      if (++evals > MAX_EVAL) { error = "too many steps"; return; }
      if ("do" in o && typeof o.do === "string") { actions.push({ t: "do", text: fill(o.do, env) }); if (actions.length > MAX_ACTIONS) { error = "too many actions"; return; } }
      else if ("web" in o) { if (actions.filter((a) => a.t === "web").length >= MAX_WEB) { error = "too many web lookups"; return; } actions.push({ t: "web", text: o.q, service: o.web }); }
      else if ("say" in o) { actions.push({ t: "say", text: fill(o.say, env) }); if (actions.length > MAX_ACTIONS) { error = "too many actions"; return; } }
      else if ("set" in o) env[o.set] = o.to;
      else if ("add" in o) env[o.add] = (Number(env[o.add]) || 0) + o.by;
      else if ("if" in o) go(test(o.if, env) ? o.then : o.else ?? []);
      else if ("repeat" in o) for (let i = 0; i < o.repeat; i++) go(o.do);
      else if ("stop" in o) stopped = true;
    }
  };
  go(steps);
  return error ? { actions: actions.slice(0, MAX_ACTIONS), error } : { actions };
}

/** Tries a skill on scratch time-and-day settings (morning, evening, weekend…). Nothing runs. Null when fine, else why not. */
export function trial(s: Pick<Skill, "steps">): string | null {
  for (const h of [7, 13, 22]) for (const d of [new Date(2026, 0, 5, h, 0), new Date(2026, 0, 10, h, 0)]) {
    const p = plan(s.steps, envAt(d));
    if (p.error) return `it ${p.error}`;
    if (!p.actions.some((a) => a.t === "do" || a.t === "web")) return "it does nothing on some days";
  }
  return null;
}

// ------------------------------------------------------------------ matching and rules
/** Which skill a whole short sentence asks for. Unsure means none. */
export function matchSkill(text: string, list: Skill[]): Skill | null {
  const raw = String(text ?? "").trim();
  if (!raw || raw.length > 80) return null;
  const w = words(raw);
  if (!w.length || w.length > 8) return null;
  let best: { s: Skill; v: number } | null = null; let second = 0;
  for (const s of list) {
    if (s.off || (riskOf(s) === "ask" && !s.allowed)) continue;
    const v = Math.max(dice(w, words(s.name)), ...s.say.map((p) => dice(w, words(p))));
    if (!best || v > best.v) { if (best) second = best.v; best = { s, v }; } else if (v > second) second = v;
  }
  return best && best.v >= 0.8 && best.v - second >= 0.1 ? best.s : null;
}

/** What to do with a skill that arrived from elsewhere: use it and say so, or wait for a yes. */
export const arrival = (s: Skill): "use" | "wait" => (riskOf(s) === "free" && !trial(s) ? "use" : "wait");

export type Merge = { list: Skill[]; added: Skill[]; waiting: Skill[]; removed: string[] };
/** Joins skills from another device. Our own on/off and approvals win; removed ones (gone keys) stay removed. */
export function mergeSkills(mine: Skill[], incoming: Skill[], gone: string[]): Merge {
  const removed = mine.filter((s) => gone.includes(s.id)).map((s) => s.name);
  const list = mine.filter((s) => !gone.includes(s.id));
  const added: Skill[] = []; const waiting: Skill[] = [];
  for (const s of incoming) {
    if (gone.includes(s.id) || list.some((m) => m.id === s.id)) continue;
    if (arrival(s) === "use") { const n = { ...s, made: "device" as const, allowed: true, off: false }; list.push(n); added.push(n); }
    else { const n = { ...s, made: "device" as const, allowed: false, off: false }; list.push(n); waiting.push(n); }
  }
  return { list: list.slice(-MAX_SKILLS), added, waiting, removed };
}

export const skillLine = (s: Skill): string => `“${s.name}” (say: “${s.say[0]}”)`;
/** One line for the chat when skills arrived. */
export function arrivalLine(m: Merge, from: string): string | null {
  const parts: string[] = [];
  if (m.added.length) parts.push(`learned ${m.added.length === 1 ? "a skill" : `${m.added.length} skills`}: ${m.added.map(skillLine).join(", ")}`);
  if (m.waiting.length) parts.push(`got ${m.waiting.length === 1 ? "a skill" : `${m.waiting.length} skills`} that ${m.waiting.length === 1 ? "needs" : "need"} your yes before use: ${m.waiting.map((s) => `“${s.name}”`).join(", ")} (say “allow ${m.waiting[0].name}”)`);
  if (m.removed.length) parts.push(`removed ${m.removed.map((n) => `“${n}”`).join(", ")} as you did there`);
  return parts.length ? `From ${from || "your other device"} I ${parts.join("; ")}.` : null;
}

export const describeSkill = (s: Skill): string => {
  const t = riskOf(s) === "ask" ? (s.allowed ? "needs care, allowed" : "waiting for your yes") : "safe";
  return `“${s.name}” — ${s.off ? "paused" : t}; say “${s.say[0]}”. Steps: ${doTexts(s.steps).slice(0, 4).join(", then ")}${doTexts(s.steps).length > 4 ? "…" : ""}`;
};

// ------------------------------------------------------------------ chat commands
export type SkillCmd = { kind: "list" } | { kind: "allow" | "delete" | "pause" | "resume"; name: string } | { kind: "make"; what: string };
export function parseSkillCmd(text: string): SkillCmd | null {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z0-9' ]+/g, " ").replace(/\s+/g, " ").trim();
  if (/^(?:what |which |show |list )?(?:skills|things) (?:did you|have you) (?:make|made|learn|learned|teach yourself|taught yourself)(?: lately| so far)?$/.test(t) || /^(?:show |list |what are )?(?:my )?(?:learned|taught|self made|new) skills$/.test(t)) return { kind: "list" };
  let m = /^(allow|approve|delete|remove|pause|resume|turn on|turn off) (?:the |my )?(.{3,40}?)(?: skill)?$/.exec(t);
  if (m) { const k = m[1]; return { kind: k === "allow" || k === "approve" ? "allow" : k === "delete" || k === "remove" ? "delete" : k === "pause" || k === "turn off" ? "pause" : "resume", name: m[2] }; }
  m = /^(?:make|create|build|teach yourself|learn) (?:a |an |yourself a )?(?:new )?skill (?:to|for|that|which) (.{6,100})$/.exec(t) ?? /^teach yourself (?:to |how to )(.{6,100})$/.exec(t);
  return m ? { kind: "make", what: m[1] } : null;
}
export const findByName = (list: Skill[], name: string): Skill | undefined => { const n = words(name).join(" "); return list.find((s) => words(s.name).join(" ") === n) ?? list.find((s) => words(s.name).join(" ").startsWith(n) && n.length >= 4); };

// ------------------------------------------------------------------ asking an AI to write one
export const MAKE_PROMPT = (what: string): string =>
  `Write ONE small skill for a phone assistant. The person wants: "${what}".\nA skill is JSON: {"name": 2-4 plain words, "say": [2-4 short ways to ask for it, letters only], "steps": [...]}.\nEach step is {"do":"a short plain sentence the assistant already understands, such as what is the time, read my tasks, how much battery is left, tidy my downloads, back up to google now"} or {"say":"a short message"} or {"web":"weather","q":"Lagos"} (web services: weather = a city, wiki = a topic, define = one word; the query is plain letters, written literally) or {"if":{"var":"hour","op":"under","value":12},"then":[...],"else":[...]} or {"repeat":2,"do":[...]} or {"set":"x","to":1}. Variables you may read: hour, minute, weekday (mon..sun), weekend (yes/no), day.\nUse only things a phone assistant can do by saying a sentence. No private data, no passwords. If it truly needs new app code, answer {"needsCode":"one sentence on what is missing"} instead.\nAnswer with the JSON only.`;

export type Made = { skill: Skill } | { needsCode: string } | { error: string };
export function parseMade(reply: string): Made {
  try {
    const m = /\{[\s\S]*\}/.exec(String(reply ?? ""));
    if (!m) return { error: "no answer" };
    const o = JSON.parse(m[0]) as Record<string, unknown>;
    if (typeof o.needsCode === "string") return { needsCode: o.needsCode.replace(/[^A-Za-z0-9 ,.'-]/g, "").slice(0, 160) };
    const s = parseSkill(o, "diablo");
    if (!s) return { error: "the idea did not pass the safety rules" };
    const bad = trial(s);
    return bad ? { error: bad } : { skill: s };
  } catch { return { error: "could not read the answer" }; }
}
