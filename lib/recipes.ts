/** Runs a recipe: the morning brief from the phone's own data, or several existing skills one after another. */
import { describeAlarm } from "../shared/alarms";
import { buildBrief, matchRecipe, recipeList, asksForRecipes, type Recipe } from "../shared/recipes";
import { noteTitle, openNotes, visibleNotes } from "../shared/notes";
import { logActivity, quietly } from "./activity";
import { loadAlarms } from "./alarm-store";
import { kv, listTasks, loadNotes } from "./storage";
import { runPhone, type OfflineContext } from "./offline-agent";
import type { PhoneCommand } from "../shared/offline";

async function brief(now = new Date()): Promise<string> {
  const alarms = (await loadAlarms(kv)).map((a) => `${describeAlarm(a, now)}${a.label ? ` (${a.label})` : ""}`);
  const tasks = (await listTasks(kv, "open")).map((t) => ({ title: t.title, dueDate: t.dueDate }));
  const since = now.getTime() - 2 * 86_400_000;
  const notes = openNotes(visibleNotes(await loadNotes(kv))).filter((n) => Date.parse(n.updatedAt ?? "") >= since).map((n) => noteTitle(n)).filter(Boolean);
  return buildBrief({ now, alarms, tasks, notes });
}

/** A recipe or the list of recipes for this sentence, or null (the sentence is then handled the normal way). */
export async function recipeReply(text: string, ctx: OfflineContext, allowedTools: string[]): Promise<string | null> {
  try {
    if (asksForRecipes(text)) return recipeList();
    const r = matchRecipe(text);
    return r ? await runRecipe(r, ctx, allowedTools) : null;
  } catch { return null; }
}

export async function runRecipe(r: Recipe, ctx: OfflineContext, allowedTools: string[]): Promise<string> {
  const parts: string[] = [];
  for (const step of r.steps) {
    if (step.kind === "brief") { parts.push(await quietly(() => brief())); continue; }
    if (!allowedTools.includes(step.tool)) { parts.push(`${step.title}: skipped, that skill is switched off.`); continue; }
    const said = await runPhone({ kind: step.tool, ...(step.args ?? {}) } as unknown as PhoneCommand, ctx, allowedTools);
    parts.push(`${step.title}\n${said ?? "I could not do that one just now."}`);
  }
  void logActivity({ tool: "recipe", cat: "other", summary: `Ran the “${r.name}” recipe` });
  return `${r.name}\n\n${parts.join("\n\n")}`;
}
