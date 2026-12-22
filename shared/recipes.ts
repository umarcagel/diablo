/**
 * Recipes: several of Diablo's own skills combined into one request, working without the AI or the internet.
 * "morning brief" reads what is on the phone; the others run existing skills one after another.
 * Only skills Diablo already has, and only ones the person has switched on; anything that changes things still asks first.
 */
export type Step = { kind: "brief" } | { kind: "skill"; tool: string; args?: Record<string, unknown>; title: string };
export type Recipe = { id: string; name: string; what: string; say: string[]; steps: Step[] };

const skill = (tool: string, title: string, args?: Record<string, unknown>): Step => ({ kind: "skill", tool, title, args });

export const RECIPES: readonly Recipe[] = [
  {
    id: "morning_brief", name: "Morning brief", what: "the date, your alarms, tasks that are due, and notes you were working on",
    say: ["morning brief", "give me my morning brief", "brief me", "start my day", "what does my day look like", "what do I have today", "give me my daily brief", "my day"],
    steps: [{ kind: "brief" }],
  },
  {
    id: "end_of_day", name: "End of day", what: "open tasks, tomorrow's alarms, then a Google backup",
    say: ["end of day", "wrap up my day", "close out my day", "end of day routine", "finish my day", "end my day"],
    steps: [{ kind: "brief" }, skill("google_backup_now", "Backing up to Google")],
  },
  {
    id: "tidy_and_backup", name: "Tidy and back up", what: "tidies your downloads (you can undo it), then backs up to Google",
    say: ["tidy and back up", "tidy up and back up", "clean up and back up", "tidy my downloads and back up", "tidy then backup", "organise and back up"],
    steps: [skill("tidy_downloads", "Tidying downloads"), skill("google_backup_now", "Backing up to Google")],
  },
  {
    id: "phone_checkup", name: "Phone checkup", what: "battery and storage, risky apps, heavy apps and the phone's health",
    say: ["phone checkup", "full phone checkup", "check everything on my phone", "give me a full checkup", "full health check", "check up on my phone", "do a full phone check", "complete phone check"],
    steps: [skill("phone_status", "Battery and storage"), skill("guardian_scan_apps", "Apps"), skill("guardian_heavy_apps", "Heavy apps"), skill("guardian_phone_health", "Phone health")],
  },
  {
    id: "free_up_space", name: "Free up space", what: "shows where the space went, your duplicates and the recycle folder",
    say: ["free up space", "make room on my phone", "help me free up space", "i need to free up space", "i need more space", "free some space", "clear space", "make space"],
    steps: [skill("space_report", "Where the space went"), skill("find_duplicates", "Duplicates"), skill("list_recycle", "Recycle folder")],
  },
];

// Plain words, not the skills' synonym groups: "day" must not mean "date" here.
const STOP = new Set(["please", "can", "could", "would", "you", "the", "a", "an", "me", "my", "i", "to", "for", "of", "do", "now", "hey", "diablo", "just", "kindly"]);
export const words = (s: string): string[] => String(s ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w && !STOP.has(w));
export const dice = (a: string[], b: string[]): number => {
  const bs = new Set(b); const shared = a.filter((x) => bs.has(x)).length;
  return a.length + b.length ? (2 * shared) / (a.length + b.length) : 0;
};

/** Matches a whole short sentence to a recipe. Unsure means no recipe: the sentence goes on to the normal path. */
export function matchRecipe(text: string): Recipe | null {
  const raw = String(text ?? "").trim();
  if (!raw || raw.length > 80) return null;
  const w = words(raw);
  if (!w.length || w.length > 7) return null;
  let best: { r: Recipe; s: number } | null = null; let second = 0;
  for (const r of RECIPES) {
    const s = Math.max(...r.say.map((p) => dice(w, words(p))));
    if (!best || s > best.s) { if (best) second = best.s; best = { r, s }; } else if (s > second) second = s;
  }
  return best && best.s >= 0.8 && best.s - second >= 0.1 ? best.r : null;
}

/** "what recipes do you have" and similar. */
export const asksForRecipes = (text: string): boolean => {
  const t = String(text ?? "").toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(?:what |which |show |list |tell me )?(?:my |your |the )?(?:recipes?|combined tasks|ready made tasks)(?: do you (?:have|know))?$/.test(t) || /^what recipes (?:do you have|can you do|are there)$/.test(t);
};
export const recipeList = (): string => `Ready-made combined tasks (they work without the AI):\n${RECIPES.map((r) => `• ${r.name}: ${r.what}`).join("\n")}\nJust say the name, for example “${RECIPES[0].say[0]}”.`;

// ---------------------------------------------------------------- the brief
export type BriefData = {
  now: Date;
  alarms: string[];                                   // already described, e.g. "6:30 AM, every weekday"
  tasks: Array<{ title: string; dueDate?: string }>;  // open tasks
  notes: string[];                                    // titles of notes touched in the last two days (never private ones)
  tomorrowOnly?: boolean;
};
const ymd = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function buildBrief(d: BriefData): string {
  const today = ymd(d.now);
  const overdue = d.tasks.filter((t) => t.dueDate && t.dueDate < today);
  const dueToday = d.tasks.filter((t) => t.dueDate === today);
  const rest = d.tasks.filter((t) => !t.dueDate || t.dueDate > today);
  const lines: string[] = [d.now.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" })];
  const list = (title: string, items: string[], cap = 5) => { if (items.length) lines.push(`${title}\n${items.slice(0, cap).map((x) => `• ${x}`).join("\n")}${items.length > cap ? `\n…and ${items.length - cap} more` : ""}`); };
  list(d.alarms.length ? "Alarms" : "", d.alarms);
  if (!d.alarms.length) lines.push("No alarms set.");
  list("Overdue", overdue.map((t) => t.title));
  list("Due today", dueToday.map((t) => t.title));
  if (!overdue.length && !dueToday.length) lines.push(rest.length ? `Nothing due today. ${rest.length} other open task${rest.length === 1 ? "" : "s"}.` : "No open tasks.");
  list("Notes you were working on", d.notes, 3);
  return lines.join("\n\n");
}
