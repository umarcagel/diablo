import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, planReminders, briefingText, parseDueDate, inQuiet, WINDOW_DAYS, type ReminderTask } from "../shared/reminders";
import { PRIME_DIRECTIVE, primeDirectiveLine } from "../shared/prime-directive";
import { parseBackupText } from "../shared/backup";

const now = new Date(2026, 10, 16, 8, 0, 0); // 16 Nov 2026, 08:00
const task = (o: Partial<ReminderTask> = {}): ReminderTask => ({ id: "t1", title: "Call the bank", done: false, createdAt: new Date(2026, 10, 10).toISOString(), ...o });

describe("planReminders", () => {
  it("reminds daily at 11:00 until done", () => {
    const plan = planReminders([task()], DEFAULT_PREFS, now);
    expect(plan.length).toBe(WINDOW_DAYS);
    expect(plan.every((p) => p.at.getHours() === 11)).toBe(true);
  });
  it("stops once done or dropped", () => {
    expect(planReminders([task({ done: true })], DEFAULT_PREFS, now).length).toBe(0);
    expect(planReminders([task({ dropped: true })], DEFAULT_PREFS, now).length).toBe(0);
  });
  it("escalates with age", () => {
    const plan = planReminders([task({ createdAt: new Date(2026, 10, 15).toISOString() })], DEFAULT_PREFS, now);
    expect(plan[0].tone).toBe("gentle");
    expect(plan.some((p) => p.tone === "firm")).toBe(true);
    expect(plan[plan.length - 1].tone).toBe("ask");
  });
  it("shows the task text", () => {
    expect(planReminders([task()], DEFAULT_PREFS, now)[0].body.includes("Call the bank")).toBe(true);
  });
  it("lead-up reminders for dated tasks", () => {
    const plan = planReminders([task({ dueDate: "2026-11-23" })], DEFAULT_PREFS, now);
    const tones = plan.map((p) => p.tone);
    expect(tones.filter((t) => t === "lead").length).toBe(3);
    expect(tones.includes("due")).toBe(true);
    expect(tones.includes("overdue")).toBe(true);
  });
  it("snooze skips days and 3 snoozes asks to re-plan", () => {
    const plan = planReminders([task({ snoozedUntil: "2026-11-20", snoozeCount: 3 })], DEFAULT_PREFS, now);
    expect(plan[0].at.getDate()).toBe(20);
    expect(plan[0].tone).toBe("replan");
  });
  it("respects quiet hours and disabled", () => {
    expect(inQuiet(23, DEFAULT_PREFS) && inQuiet(3, DEFAULT_PREFS) && !inQuiet(11, DEFAULT_PREFS)).toBe(true);
    const plan = planReminders([task()], { ...DEFAULT_PREFS, hour: 23 }, now);
    expect(plan[0].at.getHours()).toBe(7);
    expect(planReminders([task()], { ...DEFAULT_PREFS, enabled: false }, now).length).toBe(0);
  });
  it("caps individual notifications per day", () => {
    const many = Array.from({ length: 15 }, (_, i) => task({ id: `t${i}`, title: `Task ${i}` }));
    const plan = planReminders(many, DEFAULT_PREFS, now);
    expect(plan.length).toBe(WINDOW_DAYS * 11);
  });
  it("does not remind on the day a task was added", () => {
    const plan = planReminders([task({ createdAt: now.toISOString() })], DEFAULT_PREFS, now);
    expect(plan[0].at.getDate()).toBe(17);
  });
});

describe("helpers", () => {
  it("parses due dates", () => {
    expect(parseDueDate("2026-12-01")).toBe("2026-12-01");
    expect(parseDueDate("2026-13-45")).toBe(undefined);
    expect(parseDueDate("tomorrow")).toBe(undefined);
  });
  it("briefing lists open tasks", () => {
    expect(briefingText([], now)).toBe(null);
    expect((briefingText([task()], now) ?? "").includes("Call the bank")).toBe(true);
  });
  it("prime directive fits and forbids self-completion", () => {
    expect(PRIME_DIRECTIVE.length <= 900).toBe(true);
    expect(primeDirectiveLine().includes("NEVER mark a task done yourself")).toBe(true);
  });
  it("new task fields survive backup validation", () => {
    const b = JSON.stringify({ format: "diablo-backup", version: 1, exportedAt: now.toISOString(), conversation: { messages: [], archives: [] }, memories: [], notes: [], tasks: [{ id: "a", title: "x", done: false, createdAt: now.toISOString(), dueDate: "2026-12-01", critical: true, snoozeCount: 2 }] });
    const r: any = parseBackupText(b);
    expect(JSON.stringify(r).includes("2026-12-01")).toBe(true);
  });
});
