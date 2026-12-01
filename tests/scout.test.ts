import { describe, expect, it } from "vitest";
import { SCOUT_CATEGORIES, hourLabel, inQuietHours, inboxWorthy, parseConfig } from "../shared/scout";

describe("scout", () => {
  it("quiet hours wrap past midnight", () => {
    expect(inQuietHours(23, 22, 7)).toBe(true);
    expect(inQuietHours(3, 22, 7)).toBe(true);
    expect(inQuietHours(7, 22, 7)).toBe(false);
    expect(inQuietHours(12, 22, 7)).toBe(false);
    expect(inQuietHours(12, 9, 9)).toBe(false);
    expect(inQuietHours(10, 9, 17)).toBe(true);
  });
  it("hour labels are plain words", () => {
    expect(hourLabel(0)).toBe("12 am");
    expect(hourLabel(11)).toBe("11 am");
    expect(hourLabel(12)).toBe("12 pm");
    expect(hourLabel(22)).toBe("10 pm");
  });
  it("config falls back to safe defaults: off, quiet 10pm-7am, briefing 11am, all kinds on", () => {
    const c = parseConfig(undefined);
    expect(c.enabled).toBe(false);
    expect([c.quietStart, c.quietEnd, c.briefingHour]).toEqual([22, 7, 11]);
    expect(c.speak).toBe(true);
    for (const k of SCOUT_CATEGORIES) expect(c.cats[k.id]).toBe(true);
    expect(parseConfig({ quietStart: 99, cats: { money: false } }).quietStart).toBe(22);
    expect(parseConfig({ cats: { money: false } }).cats.money).toBe(false);
  });
  it("only dates and money that point at a file go to the inbox", () => {
    const base = { id: "x", title: "t", text: "Pay the school fees on 12 Mar", path: "Download/a.png" };
    expect(inboxWorthy({ ...base, cat: "deadlines" })).toBe(true);
    expect(inboxWorthy({ ...base, cat: "cleanup" })).toBe(false);
    expect(inboxWorthy({ ...base, cat: "money", path: "" })).toBe(false);
  });
});

import { tasksForScout } from "../shared/scout";
describe("scout tasks", () => {
  it("passes only open tasks, with a valid due day", () => {
    const r = tasksForScout([
      { title: "Pay rent", done: false, dueDate: "2026-12-05", createdAt: "2026-11-01T10:00:00Z" },
      { title: "Done thing", done: true, createdAt: "2026-11-01T10:00:00Z" },
      { title: "Dropped", done: false, dropped: true, createdAt: "2026-11-01T10:00:00Z" },
      { title: "No date", done: false, dueDate: "soon", createdAt: "2026-11-01T10:00:00Z" },
    ]);
    expect(r.map((x) => x.title)).toEqual(["Pay rent", "No date"]);
    expect(r[0].due).toBe("2026-12-05");
    expect(r[1].due).toBe("");
  });
  it("evening look-ahead is on by default", () => {
    expect(parseConfig({}).evening).toBe(true);
    expect(parseConfig({ evening: false }).evening).toBe(false);
  });
});
