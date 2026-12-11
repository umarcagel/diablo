import { describe, expect, it } from "vitest";
import { EXAMPLES, nextTip, phoneCommand, pickExamples, statusLine } from "../shared/chat-offers";

describe("statusLine", () => {
  it("says nothing when nothing is going on", () => {
    expect(statusLine({ phones: 0, pcs: 0, waiting: 0, failed: 0, tasksToday: 0, fromPhone: 0 })).toBe("");
  });
  it("uses real numbers", () => {
    expect(statusLine({ phones: 1, pcs: 1, waiting: 2, failed: 0, tasksToday: 1, fromPhone: 3 })).toBe("Other phone connected · PC connected · 2 waiting to send · 3 new items received · 1 task today");
  });
});

describe("pickExamples", () => {
  it("skips features already used and rotates", () => {
    const a = pickExamples(["phone", "ring"], 3, 0);
    expect(a.length).toBe(3);
    expect(a.every((e) => e.feature !== "phone" && e.feature !== "ring")).toBe(true);
    expect(pickExamples([], 3, 1)[0].id).not.toBe(pickExamples([], 3, 0)[0].id);
  });
  it("falls back to everything when all are used", () => {
    const all = Array.from(new Set(EXAMPLES.map((e) => e.feature)));
    expect(pickExamples(all, 3, 0).length).toBe(3);
  });
});

describe("phoneCommand", () => {
  it("matches short phone phrases only", () => {
    expect(phoneCommand("Ring my other phone")).toBe("ring");
    expect(phoneCommand("find my phone!")).toBe("ring");
    expect(phoneCommand("send this to my phone")).toBe("send-last");
    expect(phoneCommand("Open my other phone")).toBe("open");
    expect(phoneCommand("how do I ring my phone from a laptop")).toBe(null);
    expect(phoneCommand("send this to my phone tomorrow")).toBe(null);
  });
});

describe("nextTip", () => {
  it("shows one tip once", () => {
    const c = { phones: 1, pcs: 0, notes: 2, dismissed: [] as string[] };
    const t = nextTip(c);
    expect(t?.id).toBe("tip-note-phone");
    expect(nextTip({ ...c, dismissed: ["tip-note-phone"] })?.id).toBe("tip-pc");
    expect(nextTip({ ...c, dismissed: ["tip-note-phone", "tip-pc"] })).toBe(null);
  });
  it("suggests connecting only when nothing is paired", () => {
    expect(nextTip({ phones: 0, pcs: 0, notes: 1, dismissed: [] })?.id).toBe("tip-add-phone");
    expect(nextTip({ phones: 0, pcs: 0, notes: 0, dismissed: [] })).toBe(null);
  });
});
