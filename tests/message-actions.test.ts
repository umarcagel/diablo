import { describe, expect, it } from "vitest";
import { MESSAGE_ACTIONS, minutesToMorning, plainText, titleFrom } from "../shared/message-actions";

describe("message actions", () => {
  it("every action has a label and icon", () => {
    for (const a of MESSAGE_ACTIONS) {
      expect(a.label.length).toBeGreaterThan(2);
      expect(a.icon.length).toBeGreaterThan(2);
    }
    expect(new Set(MESSAGE_ACTIONS.map((a) => a.id)).size).toBe(MESSAGE_ACTIONS.length);
  });
  it("plain text drops attachment lines", () => {
    expect(plainText("Hello\n📎 a.pdf\n\n\n\nBye")).toBe("Hello\n\nBye");
  });
  it("titles come from the first real line", () => {
    expect(titleFrom("## Plan for Monday\nmore")).toBe("Plan for Monday");
    expect(titleFrom("")).toBe("From chat");
    expect(titleFrom("y".repeat(200)).length).toBeLessThanOrEqual(60);
  });
  it("tomorrow morning is the next 9 am", () => {
    expect(minutesToMorning(new Date(2026, 11, 2, 23, 0))).toBe(600);
    expect(minutesToMorning(new Date(2026, 11, 3, 8, 0))).toBe(25 * 60);
    expect(minutesToMorning(new Date(2026, 11, 3, 3, 0))).toBe(6 * 60);
  });
});
