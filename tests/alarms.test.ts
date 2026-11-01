import { describe, expect, it } from "vitest";
import { cleanSpokenLine, describeAlarm, formatTime, nextOneOff, parseAlarmCommand, parseClock, personaFor, pickLine, stageFor } from "../shared/alarms";

describe("alarms", () => {
  it("parses clock times", () => {
    expect(parseClock("07:30")).toEqual({ hour: 7, minute: 30 });
    expect(parseClock("7pm")).toEqual({ hour: 19, minute: 0 });
    expect(parseClock("12am")).toEqual({ hour: 0, minute: 0 });
    expect(parseClock("12:15 PM")).toEqual({ hour: 12, minute: 15 });
    expect(parseClock("25:00")).toBeNull();
    expect(parseClock("13pm")).toBeNull();
    expect(parseClock("soon")).toBeNull();
  });
  it("finds the next one-off time", () => {
    const now = new Date(2026, 10, 1, 8, 0, 0);
    expect(nextOneOff(9, 0, now)!.getDate()).toBe(1);
    expect(nextOneOff(7, 0, now)!.getDate()).toBe(2);
    expect(nextOneOff(7, 0, now, "2026-11-05")!.getDate()).toBe(5);
    expect(nextOneOff(7, 0, now, "2026-10-01")).toBeNull();
    expect(nextOneOff(7, 0, now, "bad")).toBeNull();
  });
  it("formats and describes", () => {
    expect(formatTime(0, 5)).toBe("12:05 AM");
    expect(formatTime(13, 30)).toBe("1:30 PM");
    expect(describeAlarm({ hour: 6, minute: 0, repeat: "weekdays" })).toBe("6:00 AM every weekday");
  });
  it("escalates and fills lines", () => {
    expect(stageFor(0)).toBe(0);
    expect(stageFor(2)).toBe(1);
    expect(stageFor(5)).toBe(2);
    const line = pickLine("butler", 0, { time: "6:30 AM", label: "gym", tasks: ["call the bank"] }, () => 0);
    expect(line.includes("6:30 AM")).toBe(true);
    expect(line.includes("gym")).toBe(true);
    expect(line.includes("call the bank")).toBe(true);
    expect(line.includes("{")).toBe(false);
  });
  it("mixes personas", () => {
    const seen = new Set([0, 1, 2, 3, 4].map((i) => personaFor("alarm-x", i)));
    expect(seen.size).toBe(5);
  });
  it("understands voice commands", () => {
    expect(parseAlarmCommand("I'm up!")).toEqual({ kind: "dismiss" });
    expect(parseAlarmCommand("stop the alarm")).toEqual({ kind: "dismiss" });
    expect(parseAlarmCommand("snooze")).toEqual({ kind: "snooze", minutes: 10 });
    expect(parseAlarmCommand("snooze 15 minutes")).toEqual({ kind: "snooze", minutes: 15 });
    expect(parseAlarmCommand("snooze for five minutes")).toEqual({ kind: "snooze", minutes: 5 });
    expect(parseAlarmCommand("what's the weather")).toEqual({ kind: "none" });
  });
  it("cleans AI lines", () => {
    expect(cleanSpokenLine('  "**Rise** and shine"\n ')).toBe("Rise and shine");
  });
});

import { cancelAlarms, createAlarm, finishAlarm, loadAlarms } from "../lib/alarm-store";

const memKv = () => {
  const m = new Map<string, string>();
  return { getItem: async (k: string) => m.get(k) ?? null, setItem: async (k: string, v: string) => void m.set(k, v), removeItem: async (k: string) => void m.delete(k) };
};
const fakeSched = () => {
  const cancelled: string[] = [];
  return { cancelled, schedule: async () => ["n1", "n2"], cancel: async (ids: string[]) => void cancelled.push(...ids) };
};

describe("alarm store", () => {
  it("creates, lists, cancels and finishes alarms", async () => {
    const kv = memKv();
    const s = fakeSched();
    const now = new Date(2026, 10, 1, 8, 0, 0);
    const r = await createAlarm(kv, s, { hour: 6, minute: 30, label: "gym" }, now);
    expect(r.ok).toBe(true);
    const t = await createAlarm(kv, s, { minutesFromNow: 20 }, now);
    expect(t.ok && new Date(t.alarm.at!).getMinutes()).toBe(20);
    expect((await loadAlarms(kv)).length).toBe(2);
    expect((await createAlarm(kv, s, { minutesFromNow: 5, repeat: "daily" }, now)).ok).toBe(false);
    expect((await createAlarm(kv, s, {}, now)).ok).toBe(false);
    const gone = await cancelAlarms(kv, s, "gym");
    expect(gone.length).toBe(1);
    expect(s.cancelled).toEqual(["n1", "n2"]);
    const only = (await loadAlarms(kv))[0];
    await finishAlarm(kv, s, only.id);
    expect((await loadAlarms(kv)).length).toBe(0);
  });
  it("keeps repeating alarms after they ring", async () => {
    const kv = memKv();
    const s = fakeSched();
    const r = await createAlarm(kv, s, { hour: 6, minute: 0, repeat: "weekdays" });
    if (!r.ok) throw new Error("fail");
    await finishAlarm(kv, s, r.alarm.id);
    expect((await loadAlarms(kv)).length).toBe(1);
  });
  it("reports a scheduling failure", async () => {
    const kv = memKv();
    const bad = { schedule: async () => { throw new Error("denied"); }, cancel: async () => undefined };
    const r = await createAlarm(kv, bad, { hour: 6, minute: 0 });
    expect(r.ok).toBe(false);
    expect((await loadAlarms(kv)).length).toBe(0);
  });
});

import { nextRepeatTime } from "../shared/alarms";
describe("repeat times", () => {
  it("skips weekends for weekday alarms", () => {
    const fri = new Date(2026, 10, 6, 10, 0, 0); // Friday 6 Nov 2026
    const next = nextRepeatTime(7, 0, "weekdays", fri);
    expect(next.getDay()).toBe(1);
    expect(nextRepeatTime(7, 0, "daily", fri).getDate()).toBe(7);
    expect(nextRepeatTime(11, 0, "daily", fri).getDate()).toBe(6);
  });
});

import { assembleBank, DEFAULT_FLAVORS, FLAVORS, LONG_LINES, POEMS, SONGS } from "../shared/alarm-content";

describe("alarm content bank", () => {
  const base = { alarmId: "a1", time: "6:30 AM" };
  it("builds ten distinct, fully filled items", () => {
    for (let k = 0; k < 30; k++) {
      const bank = assembleBank({ ...base, alarmId: `id${k}`, rand: Math.random });
      expect(bank.length).toBe(10);
      for (const t of bank) {
        expect(t.includes("{time}")).toBe(false);
        expect(t.length).toBeGreaterThan(20);
      }
      expect(new Set(bank).size).toBe(bank.length);
    }
  });
  it("uses only persona lines when no flavors are on", () => {
    const bank = assembleBank({ ...base, flavors: [] });
    expect(bank.length).toBe(10);
    expect(bank.every((t) => !POEMS.includes(t) && !SONGS.includes(t))).toBe(true);
  });
  it("can be limited to poems", () => {
    const bank = assembleBank({ ...base, flavors: ["poems"] });
    expect(bank.some((t) => POEMS.includes(t))).toBe(true);
  });
  it("long lines are longer than short ones and flavors are unique", () => {
    expect(new Set(FLAVORS.map((f) => f.id)).size).toBe(DEFAULT_FLAVORS.length);
    for (const p of Object.values(LONG_LINES)) for (const stage of p) for (const l of stage) expect(l.length).toBeGreaterThan(80);
  });
});

import { buildBriefing } from "../shared/briefing";

describe("morning briefing", () => {
  const now = new Date(2026, 10, 2, 6, 30);
  it("mentions the date, reminder and tasks", () => {
    const t = buildBriefing({ now, label: "Gym", tasks: ["Pay rent", "Call Sam"] });
    expect(t).toContain("6:30 AM");
    expect(t).toContain("Monday, November 2");
    expect(t).toContain("Gym");
    expect(t).toContain("2 open tasks");
  });
  it("handles no tasks", () => {
    expect(buildBriefing({ now })).toContain("no open tasks");
  });
});
