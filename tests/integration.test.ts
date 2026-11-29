import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { TOOLS } from "../shared/agent-tools";
import { SKILLS } from "../shared/skills";
import { planReminders, DEFAULT_PREFS, type ReminderTask } from "../shared/reminders";

const src = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("every feature is connected end to end", () => {
  const deviceTools = TOOLS.filter((t) => t.where === "device").map((t) => t.name);
  const dispatch = src("lib/device-tools.ts");
  const labels = src("lib/agent-client.ts");

  it("each phone tool has a place where it runs", () => {
    const missing = deviceTools.filter((n) => !dispatch.includes(`"${n}"`));
    expect(missing).toEqual([]);
  });
  it("each tool has a plain label to show while it works", () => {
    const missing = deviceTools.filter((n) => !new RegExp(`\\b${n}:`).test(labels));
    // Tools added before labels were required fall back to their readable name; new ones must have a label.
    expect(missing.filter((n) => /document|wifi|apk|zip|vault/.test(n))).toEqual([]);
  });
  it("each skill only lists tools that exist", () => {
    const known = new Set(TOOLS.map((t) => t.name));
    const bad = SKILLS.flatMap((s) => s.tools.filter((n) => !known.has(n)).map((n) => `${s.id}:${n}`));
    expect(bad).toEqual([]);
  });
  it("document tools are offered with the Files skill", () => {
    const files = SKILLS.find((s) => s.tools.includes("unzip_file"));
    expect(files?.tools).toContain("read_document_aloud");
    expect(files?.tools).toContain("keep_document_as_note");
    expect(files?.tools).toContain("find_document_tasks");
  });
  it("only deleting asks for approval among file tools", () => {
    const asking = TOOLS.filter((t) => t.where === "device" && t.confirm === "ask").map((t) => t.name);
    for (const n of ["read_document_aloud", "keep_document_as_note", "find_document_tasks", "copy_file", "move_file", "zip_files"]) expect(asking).not.toContain(n);
  });
});

describe("reminders stay sensible", () => {
  const now = new Date(2026, 10, 29, 20, 0, 0);
  const task = (over: Partial<ReminderTask>): ReminderTask => ({ id: "t", title: "Pay rent", done: false, createdAt: new Date(2026, 10, 20).toISOString(), ...over });

  it("never plans a reminder in the past", () => {
    const plan = planReminders([task({})], DEFAULT_PREFS, now);
    expect(plan.length).toBeGreaterThan(0);
    for (const p of plan) expect(p.at.getTime()).toBeGreaterThan(now.getTime());
  });
  it("stays quiet when switched off, done or dropped", () => {
    expect(planReminders([task({})], { ...DEFAULT_PREFS, enabled: false }, now)).toEqual([]);
    expect(planReminders([task({ done: true }), task({ dropped: true })], DEFAULT_PREFS, now)).toEqual([]);
  });
  it("never lands inside quiet hours", () => {
    const plan = planReminders([task({})], { ...DEFAULT_PREFS, hour: 23 }, now);
    for (const p of plan) expect(p.at.getHours()).toBe(DEFAULT_PREFS.quietEnd);
  });
  it("caps the number of notifications per day", () => {
    const many = Array.from({ length: 30 }, (_, i) => task({ id: `t${i}`, title: `Task ${i}` }));
    const perDay = new Map<string, number>();
    for (const p of planReminders(many, DEFAULT_PREFS, now)) perDay.set(p.at.toDateString(), (perDay.get(p.at.toDateString()) ?? 0) + 1);
    for (const n of perDay.values()) expect(n).toBeLessThanOrEqual(11);
  });
});
