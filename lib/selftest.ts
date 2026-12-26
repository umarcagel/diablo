/**
 * Diablo tests its own skills. Everything here is safe: it works on a scratch copy in memory, never touches your real notes,
 * tasks or alarms, sends nothing and costs nothing. It only reports; it fixes nothing by itself.
 */
import { DAY, WEEK, guarded, report, selfTestDue, type Check } from "../shared/selftest";
import { understand } from "../shared/intent";
import { slipped } from "../shared/score";
import { takeScore } from "./score";
import { selfCheck } from "../shared/self-check";
import { FEATURES } from "../shared/features";
import { brokenExamples } from "../shared/routes";
import { matchRecipe } from "../shared/recipes";
import { addEntries, loadActivity, quietly } from "./activity";
import { createAlarm, cancelAlarms, loadAlarms, type Scheduler } from "./alarm-store";
import { nativeAlarm } from "./alarm-native";
import { callAsync } from "./files-api";
import { checkPeer, getConfig, hasLink } from "./link";
import { hasModule } from "./phone-control";
import { configuredProviders } from "./providers-store";
import { addTask, addNote, binNote, completeTask, eraseNote, listTasks, loadNotes, kv } from "./storage";
import type { KV } from "./storage/store";

const LAST = "diablo.selftest.last.v1";
const memoryKv = (): KV => { const m = new Map<string, string>(); return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v), removeItem: async (k) => void m.delete(k) } as KV; };
const fakeScheduler: Scheduler = { schedule: async () => ["test"], cancel: async () => undefined };

export async function runSelfTest(): Promise<Check[]> {
  return quietly(async () => {
    const out: Check[] = [];
    const run = async (id: string, name: string, fn: () => Promise<{ ok: boolean; detail: string; fix?: string }>, ms?: number) => { out.push(await guarded(id, name, fn, ms)); };

    await run("storage", "Saving data", async () => {
      await kv.setItem("diablo.selftest.tmp", "ok"); const back = await kv.getItem("diablo.selftest.tmp"); await kv.removeItem("diablo.selftest.tmp");
      return { ok: back === "ok", detail: "the phone would not keep a small test value." };
    });
    await run("notes", "Notes", async () => {
      const m = memoryKv(); const n = await addNote(m, "self-test note", "self-test");
      const seen = (await loadNotes(m)).some((x) => x.id === n.id); await binNote(m, n.id); const gone = await eraseNote(m, n.id);
      return { ok: seen && gone, detail: "creating or removing a test note failed." };
    });
    await run("tasks", "Tasks", async () => {
      const m = memoryKv(); await addTask(m, "self-test task"); const open = (await listTasks(m, "open")).length;
      await completeTask(m, "self-test task"); const left = (await listTasks(m, "open")).length;
      return { ok: open === 1 && left === 0, detail: "adding or finishing a test task failed." };
    });
    await run("alarms", "Alarm logic", async () => {
      const m = memoryKv(); const r = await createAlarm(m, fakeScheduler, { minutesFromNow: 30 });
      const there = (await loadAlarms(m)).length === 1; await cancelAlarms(m, fakeScheduler, "all");
      return { ok: r.ok && there && (await loadAlarms(m)).length === 0, detail: "making or cancelling a test alarm failed." };
    });
    await run("alarm-native", "Alarm that rings", async () => {
      const n = nativeAlarm();
      return { ok: !!n, detail: "the part of the app that rings alarms is missing.", fix: "Update Diablo to the newest version." };
    });
    await run("understanding", "Understanding without internet", async () => {
      const a = understand("what's the time")?.id === "time" && understand("how much battery is left")?.id === "phone_status";
      return { ok: a && matchRecipe("morning brief")?.id === "morning_brief", detail: "it did not recognise simple sentences." };
    });
    await run("routing", "Understanding every feature", async () => {
      const bad = brokenExamples(FEATURES);
      return { ok: bad.length === 0, detail: `${bad.length} example sentence${bad.length === 1 ? "" : "s"} no longer reach their feature (${bad.slice(0, 3).join("; ")}).`, fix: "Tell Claude so the matching can be repaired." };
    });
    await run("selfcheck", "Checking its own answers", async () => {
      const sum = selfCheck("12 × 8 = 98", []).findings.length === 1 && selfCheck("12 × 8 = 96", []).findings.length === 0;
      const claim = selfCheck("I've set an alarm for 7am.", []).findings.length === 1 && selfCheck("I've set an alarm for 7am.", [{}]).findings.length === 0;
      return { ok: sum && claim, detail: "it no longer catches a wrong sum or an action it claims but did not do." };
    });
    await run("score", "Score", async () => {
      const { run: now, prev } = await takeScore();
      return { ok: !slipped(prev, now), detail: `my score fell from ${prev?.score} to ${now.score}. Now getting wrong: ${now.misses.slice(0, 3).join("; ")}.`, fix: "Tell Claude so it can be fixed." };
    });
    await run("activity", "Activity log", async () => {
      const m = memoryKv(); await addEntries(m, [{ tool: "selftest", summary: "test entry", cat: "other" }]);
      return { ok: (await loadActivity(m, "all")).length === 1, detail: "the log did not keep a test entry." };
    });
    await run("backup-lock", "Locked backup", async () => {
      const text = "self-test " + Date.now(); const s = await callAsync("memorySeal", "selftest-password", text);
      const blob = (s.data as { blob?: string } | undefined)?.blob;
      if (!s.ok || !blob) return { ok: false, detail: "it could not lock a test file." };
      const o = await callAsync("memoryOpen", "selftest-password", blob); const wrong = await callAsync("memoryOpen", "not-the-password", blob);
      const od = o.data as { ok?: boolean; text?: string } | undefined;
      const opened = !!o.ok && !!od?.ok && od.text === text;
      const refused = !wrong.ok || !(wrong.data as { ok?: boolean } | undefined)?.ok;
      return { ok: opened && refused, detail: opened ? "a wrong password was not refused." : "a locked test file did not open with the right password." };
    });
    await run("phone-tools", "Phone tools", async () => ({ ok: hasModule(), detail: "the file and phone tools are not available.", fix: "Update Diablo to the newest version." }));
    await run("ai", "AI keys", async () => {
      const n = (await configuredProviders()).length;
      return { ok: n > 0, detail: "no AI key is set, so only the offline skills work.", fix: "Add a key in Options → AI providers." };
    });
    if (hasLink()) {
      const peers = getConfig().peers;
      for (const p of peers) {
        await run(`device-${p.pid}`, `Link to ${p.nick || p.name || "a device"}`, async () => {
          const c = await checkPeer(p);
          return { ok: c.ok, detail: c.unreachable ? "it cannot be reached right now (it may be off, asleep or on another network)." : c.error || "it did not answer correctly." };
        }, 12000);
      }
    }
    return out;
  });
}

/** The self-test, its result as a short message, and the time it last ran. */
export async function selfTestReply(): Promise<string> {
  const checks = await runSelfTest();
  await kv.setItem(LAST, String(Date.now())).catch(() => undefined);
  return `${report(checks)}\nThis also runs by itself every day, even with the app closed; it only speaks up if something fails.`;
}

/** Daily, in the background: says something only if a check failed, and writes every run to the activity log. */
export async function weeklySelfTest(announce: (text: string) => void, now = Date.now()): Promise<boolean> {
  const last = Number(await kv.getItem(LAST).catch(() => 0)) || 0;
  if (!selfTestDue(last, now)) return false;
  const checks = await runSelfTest();
  await kv.setItem(LAST, String(now)).catch(() => undefined);
  const bad = checks.filter((c) => !c.ok && !c.id.startsWith("device-"));
  void addEntries(kv, [{ tool: "selftest", cat: "other", ok: !bad.length, summary: bad.length ? `Daily self-test: ${checks.length - bad.length} of ${checks.length} checks passed. Needs attention: ${bad.map((c) => c.name).join(", ")}` : `Daily self-test: all ${checks.length} checks passed.` }]);
  if (!bad.length) return false;
  announce(report(checks));
  return true;
}
export { DAY, WEEK };
