import { describe, expect, it } from "vitest";
import { assembleBank } from "../shared/alarm-content";
import { describeAlarm, nextRepeatTime, pickLine } from "../shared/alarms";
import { buildBriefing } from "../shared/briefing";
import { daypartOf, greetingFor, isWakeUp } from "../shared/daypart";
import { monthlyFrom, parseOffline } from "../shared/offline";
import { dayOfMonth, nextMonthly, parseMonthlyPhrase, repeatToRule, ruleToRepeat, upcomingMonthly } from "../shared/repeat-rules";
import { cancelAlarms, createAlarm, loadAlarms, matchAlarms, type Scheduler } from "../lib/alarm-store";

const lastSat = { kind: "last", dow: 6 } as const;
const ymd = (d: Date) => `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;

describe("last Saturday of the month", () => {
  it("is right for 4- and 5-Saturday months and year ends", () => {
    // Known dates: Jan 2026 -> 31 (5 Saturdays), Feb 2026 -> 28, Mar -> 28, Apr -> 25, Nov -> 28, Dec -> 26, Jan 2027 -> 30, Feb 2028 (leap) -> 26
    const cases: [number, number, number][] = [[2026, 0, 31], [2026, 1, 28], [2026, 2, 28], [2026, 3, 25], [2026, 10, 28], [2026, 11, 26], [2027, 0, 30], [2028, 1, 26]];
    for (const [y, m, d] of cases) {
      expect(dayOfMonth(lastSat, y, m)).toBe(d);
      expect(new Date(y, m, d).getDay()).toBe(6);
      expect(new Date(y, m, d + 7).getMonth()).not.toBe(m);
    }
  });
  it("rolls to the next month or year when this month's has passed", () => {
    expect(ymd(nextMonthly(lastSat, 6, 30, new Date(2026, 11, 12, 21, 0)))).toBe("2026-12-26");
    expect(ymd(nextMonthly(lastSat, 6, 30, new Date(2026, 11, 26, 7, 0)))).toBe("2027-1-30");
    expect(ymd(nextMonthly(lastSat, 6, 30, new Date(2026, 11, 26, 6, 29)))).toBe("2026-12-26");
    const next3 = upcomingMonthly(lastSat, 6, 30, new Date(2026, 11, 12), 3).map(ymd);
    expect(next3).toEqual(["2026-12-26", "2027-1-30", "2027-2-27"]);
  });
  it("supports nth weekday, day of month and last day", () => {
    expect(dayOfMonth({ kind: "nth", n: 2, dow: 1 }, 2026, 11)).toBe(14);
    expect(dayOfMonth({ kind: "nth", n: 1, dow: 5 }, 2026, 11)).toBe(4);
    expect(dayOfMonth({ kind: "day", day: 31 }, 2026, 1)).toBe(28);
    expect(dayOfMonth({ kind: "lastday" }, 2028, 1)).toBe(29);
  });
  it("round-trips through the repeat text and plain words", () => {
    expect(ruleToRepeat(lastSat)).toBe("monthly-last-6");
    expect(repeatToRule("monthly-last-6")).toEqual(lastSat);
    expect(repeatToRule("monthly-bogus")).toBeNull();
    expect(parseMonthlyPhrase("the last Saturday of every month")).toEqual(lastSat);
    expect(parseMonthlyPhrase("second monday")).toEqual({ kind: "nth", n: 2, dow: 1 });
    expect(parseMonthlyPhrase("15th")).toEqual({ kind: "day", day: 15 });
    expect(parseMonthlyPhrase("last day")).toEqual({ kind: "lastday" });
    expect(parseMonthlyPhrase("banana")).toBeNull();
  });
  it("works through nextRepeatTime and the list text", () => {
    const now = new Date(2026, 11, 12, 21, 0);
    expect(ymd(nextRepeatTime(6, 30, "monthly-last-6", now))).toBe("2026-12-26");
    expect(describeAlarm({ hour: 6, minute: 30, repeat: "monthly-last-6" }, now)).toBe("6:30 AM on the last Saturday of every month (next: Sat 26 Dec)");
  });
  it("is understood offline", () => {
    const cmd = parseOffline("set an alarm for 6:30am on the last saturday of every month", new Date(2026, 11, 12));
    expect(JSON.stringify(cmd)).toBe(JSON.stringify({ kind: "set_alarm", hour: 6, minute: 30, repeat: "monthly-last-6" }));
    expect(monthlyFrom("every month on the 15th")).toEqual({ kind: "day", day: 15 });
  });
});

describe("greetings follow the time of day", () => {
  it("picks the right part of the day", () => {
    expect([6, 12, 15, 17, 22, 2].map(daypartOf)).toEqual(["morning", "afternoon", "afternoon", "evening", "evening", "night"]);
    expect(greetingFor(9)).toBe("Good morning");
    expect(greetingFor(14)).toBe("Good afternoon");
    expect(greetingFor(19)).toBe("Good evening");
  });
  it("separates wake-ups from reminders", () => {
    expect(isWakeUp({ hour: 6 })).toBe(true);
    expect(isWakeUp({ hour: 6, label: "gym" })).toBe(true);
    expect(isWakeUp({ hour: 6, label: "pay the rent" })).toBe(false);
    expect(isWakeUp({ hour: 14 })).toBe(false);
  });
  it("never says good morning or wake up for an afternoon reminder", () => {
    for (const id of ["a", "b", "c", "d"]) {
      const bank = assembleBank({ alarmId: id, time: "2:00 PM", label: "team meeting", hour: 14, size: 10 });
      for (const l of bank) {
        expect(/good morning|wake|get up|sleep/i.test(l)).toBe(false);
      }
      expect(bank.some((l) => l.includes("team meeting"))).toBe(true);
    }
    expect(pickLine("coach", 0, { time: "7:00 PM", hour: 19, reminder: true }, () => 0)).toContain("Good evening");
  });
  it("keeps morning wake-ups morning", () => {
    expect(assembleBank({ alarmId: "x", time: "6:30 AM", hour: 6, size: 10 }).length).toBe(10);
    expect(buildBriefing({ now: new Date(2026, 11, 12, 6, 30) })).toContain("Good morning");
    expect(buildBriefing({ now: new Date(2026, 11, 12, 15, 0) })).toContain("Good afternoon");
  });
});

function memKv() {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) } as any;
}
const sched: Scheduler = { schedule: async (a) => [`n-${a.id}`], cancel: async () => undefined };
const now = new Date(2026, 11, 12, 21, 0);

describe("duplicates and removal by time", () => {
  it("refuses a second alarm at the same time and keeps one", async () => {
    const kv = memKv();
    const a = await createAlarm(kv, sched, { hour: 6, minute: 30, repeat: "daily" }, now);
    expect(a.ok).toBe(true);
    const b = await createAlarm(kv, sched, { hour: 6, minute: 30, repeat: "daily" }, now);
    expect(b.ok).toBe(false);
    if (!b.ok) expect(b.duplicate !== undefined).toBe(true);
    expect((await loadAlarms(kv)).length).toBe(1);
    const c = await createAlarm(kv, sched, { hour: 6, minute: 30, repeat: "daily", allowDuplicate: true }, now);
    expect(c.ok).toBe(true);
    expect((await loadAlarms(kv)).length).toBe(2);
  });
  it("allows different labels, repeats or days", async () => {
    const kv = memKv();
    await createAlarm(kv, sched, { hour: 6, minute: 30, label: "gym" }, now);
    expect((await createAlarm(kv, sched, { hour: 6, minute: 30, label: "medicine" }, now)).ok).toBe(true);
    expect((await createAlarm(kv, sched, { hour: 6, minute: 30, repeat: "daily", label: "gym" }, now)).ok).toBe(true);
    expect((await createAlarm(kv, sched, { hour: 6, minute: 30, label: "gym", date: "2026-12-20" }, now)).ok).toBe(true);
  });
  it("matches by time and removes it, asking when several match", async () => {
    const kv = memKv();
    await createAlarm(kv, sched, { hour: 6, minute: 30, repeat: "daily" }, now);
    await createAlarm(kv, sched, { hour: 7, minute: 0, repeat: "daily" }, now);
    const all = await loadAlarms(kv);
    for (const q of ["6:30", "6:30am", "6:30 AM", "the 6:30 alarm", "06:30"]) expect(matchAlarms(all, q).length).toBe(1);
    expect(matchAlarms(all, "6:30pm").length).toBe(0);
    const gone = await cancelAlarms(kv, sched, "6:30am");
    expect(gone.length).toBe(1);
    expect((await loadAlarms(kv)).map((x) => x.hour)).toEqual([7]);
    await createAlarm(kv, sched, { hour: 7, minute: 0, repeat: "daily", allowDuplicate: true }, now);
    expect(matchAlarms(await loadAlarms(kv), "7am").length).toBe(2);
  });
  it("creates a monthly alarm that survives the store", async () => {
    const kv = memKv();
    const r = await createAlarm(kv, sched, { hour: 6, minute: 30, repeat: "monthly-last-6" }, now);
    expect(r.ok).toBe(true);
    expect((await loadAlarms(kv))[0].repeat).toBe("monthly-last-6");
  });
});

import { dress } from "../shared/persona";
describe("no false 'Done' on a refusal", () => {
  it("does not open a refusal with a success line", () => {
    for (const t of [
      "You already have an alarm for 6:30 AM every day, so I didn't add another.",
      "You have no alarms set.",
      "More than one alarm matches: 6:30 AM; 6:30 PM. Tell me which one.",
    ]) {
      const out = dress(t, "full", "my lord", () => 0);
      expect(out.startsWith(t)).toBe(true);
    }
  });
});
