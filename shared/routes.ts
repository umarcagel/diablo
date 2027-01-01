/**
 * Which of Diablo's own pure matchers claims a sentence. The chat itself runs the same matchers one after another
 * (app/(tabs)/index.tsx); this list lets tests and the daily self-test prove that every example sentence of every feature
 * still reaches its handler without any AI.
 */
import { parseClearCommand } from "./activity-log";
import { phoneCommand } from "./chat-offers";
import { parseDailyCommand } from "./daily-report";
import { parseIssuesCommand } from "./issues-report";
import { isStarterCmd } from "./starter-skills";
import { parseDataQuestion } from "./data-meter";
import { wantsFilesScreen } from "./files";
import { understand } from "./intent";
import { parseActivityQuestion, parseSearchCommand } from "./material";
import { parseP2pCmd } from "./p2p";
import { matchRecipe } from "./recipes";
import { isScorecardCommand } from "./scorecard";
import { recallAsk } from "./brain/personal";
import { isResumeJob, planJob } from "./planner";
import { isScoreCommand } from "./score-command";
import { thinkCommand } from "./think";
import { secondCommand } from "./second";
import { isHardScoreCommand, isHardTestCommand } from "./hard-bench";
import { isSelfTestCommand } from "./selftest";
import { parseSkillCmd } from "./taught-skills";
import { parseWebCmd } from "./web-skills";
import { isStorageQuestion } from "./storage-health";
import { parseLessonCmd } from "./lessons-chat";
import { isAloneQuestion } from "./alone";
import { parseEverything } from "./everything";

export function routeOf(text: string, now = Date.now()): string | null {
  const t = String(text ?? "");
  if (isSelfTestCommand(t)) return "selftest";
  if (isScoreCommand(t)) return "score";
  if (thinkCommand(t) || secondCommand(t)) return "think";
  if (isHardTestCommand(t) || isHardScoreCommand(t)) return "hard-test";
  if (recallAsk(t) !== null) return "memory";
  if (planJob(t) || isResumeJob(t)) return "job";
  if (parseClearCommand(t)) return "clear-activity";
  if (parseIssuesCommand(t)) return "issues-report";
  if (parseDailyCommand(t)) return "daily-summary";
  if (isStarterCmd(t)) return "starter-skills";
  if (parseSkillCmd(t)) return "skills";
  if (matchRecipe(t)) return "recipe";
  if (parseP2pCmd(t)) return "p2p";
  if (isStorageQuestion(t)) return "storage";
  if (parseLessonCmd(t)) return "lessons";
  if (isAloneQuestion(t)) return "alone";
  if (parseEverything(t)) return "everything";
  if (parseDataQuestion(t)) return "data";
  if (isScorecardCommand(t)) return "scorecard";
  if (parseWebCmd(t)) return "web";
  if (parseActivityQuestion(t, now)) return "activity";
  if (parseSearchCommand(t)) return "search";
  if (phoneCommand(t)) return "phone";
  if (wantsFilesScreen(t)) return "files";
  if (understand(t)) return "intent";
  return null;
}

/** Example sentences that no longer reach any handler. Empty when everything still works. */
export function brokenExamples(list: ReadonlyArray<{ title: string; try?: string[] }>): string[] {
  const bad: string[] = [];
  for (const f of list) for (const s of f.try ?? []) if (!routeOf(s)) bad.push(`${f.title}: “${s}”`);
  return bad;
}
