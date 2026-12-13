import { describe, expect, it } from "vitest";
import { dayKey, formatChat, formatDay, groupByDay } from "../shared/chat-export";

const m = (id: string, role: "user" | "assistant", text: string, iso: string, kind = "text") => ({ id, role, text, createdAt: iso, kind }) as never;

describe("chat library", () => {
  const list = [
    m("2", "assistant", "Hello there", new Date(2026, 10, 2, 9, 1).toISOString()),
    m("1", "user", "Hi", new Date(2026, 10, 2, 9, 0).toISOString(), "voice"),
    m("3", "user", "Next day", new Date(2026, 10, 3, 8, 0).toISOString()),
    m("1", "user", "Hi", new Date(2026, 10, 2, 9, 0).toISOString(), "voice"),
  ];
  it("groups by local day, in order, without duplicates", () => {
    const g = groupByDay(list);
    expect([...g.keys()]).toEqual(["2026-11-02", "2026-11-03"]);
    expect(g.get("2026-11-02")!.map((x) => x.id)).toEqual(["1", "2"]);
  });
  it("formats a readable transcript", () => {
    const t = formatDay("2026-11-02", groupByDay(list).get("2026-11-02")!);
    expect(t.startsWith("Diablo AI chat: Monday, 2 November 2026")).toBe(true);
    expect(t.includes("09:00 You (voice):\nHi")).toBe(true);
    expect(t.includes("09:01 Diablo AI:\nHello there")).toBe(true);
  });
  it("skips errors and handles bad dates", () => {
    expect(formatDay("2026-11-02", [m("e", "assistant", "oops", new Date(2026, 10, 2).toISOString(), "error")]).includes("oops")).toBe(false);
    expect(dayKey("not a date")).toBe("unknown-date");
  });
  it("formats a whole chat across days with a title", () => {
    const t = formatChat("My chat", list);
    expect(t.startsWith("My chat\n=======")).toBe(true);
    expect(t.includes("Monday, 2 November 2026")).toBe(true);
    expect(t.includes("Tuesday, 3 November 2026")).toBe(true);
    expect(t.indexOf("Hi") < t.indexOf("Next day")).toBe(true);
  });
});
