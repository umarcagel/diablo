import { describe, expect, it } from "vitest";
import { addAI, addTurn, aloneText, isAloneQuestion, sum } from "../shared/alone";

describe("handled alone", () => {
  it("counts turns and AI turns per day", () => {
    let l = addTurn([], "2026-12-30"); l = addTurn(l, "2026-12-30"); l = addAI(l, "2026-12-30"); l = addTurn(l, "2026-12-31");
    expect(sum(l)).toEqual({ turns: 3, alone: 2, pct: 67 });
    expect(sum(l, "2026-12-31").turns).toBe(1);
  });
  it("never counts more AI turns than turns", () => {
    let l = addTurn([], "d"); l = addAI(l, "d"); l = addAI(l, "d");
    expect(sum(l).alone).toBe(0);
  });
  it("is honest when there is little to say", () => {
    expect(aloneText(addTurn([], "2026-12-30"), new Date(2026, 11, 30))).toMatch(/not counted enough/);
  });
  it("tells the percentage once there is enough", () => {
    let l: ReturnType<typeof addTurn> = [];
    for (let i = 0; i < 10; i++) l = addTurn(l, "2026-12-30");
    for (let i = 0; i < 3; i++) l = addAI(l, "2026-12-30");
    expect(aloneText(l, new Date(2026, 11, 30))).toMatch(/70%/);
  });
  it("recognises the question", () => {
    for (const q of ["how much do you do alone", "how much do you handle by yourself", "what percentage do you do without AI", "how independent are you"]) expect(isAloneQuestion(q)).toBe(true);
    expect(isAloneQuestion("set an alarm")).toBe(false);
  });
});
