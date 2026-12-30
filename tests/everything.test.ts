import { describe, expect, it } from "vitest";
import { everythingText, parseEverything } from "../shared/everything";

describe("everything about", () => {
  it("finds the subject", () => {
    expect(parseEverything("everything about the solar quote")).toBe("solar quote");
    expect(parseEverything("What do I have on Emeka?")).toBe("Emeka");
    expect(parseEverything("find everything on invoices")).toBe("invoices");
    expect(parseEverything("show me everything I have about the generator")).toBe("generator");
  });
  it("ignores other questions", () => {
    expect(parseEverything("everything about me")).toBeNull();
    expect(parseEverything("what can you do")).toBeNull();
    expect(parseEverything("set an alarm for 7")).toBeNull();
  });
  it("groups what was found and says plainly when nothing was", () => {
    const t = everythingText("solar", [
      { source: "note", title: "Quote", text: "Solar quote 4 kVA", score: 3 },
      { source: "task", title: "Call", text: "Call the solar man", score: 2 },
    ]);
    expect(t).toContain("across 2 places");
    expect(t).toContain("Notes (1)");
    expect(t).toContain("Tasks (1)");
    expect(everythingText("zzz", [])).toContain("found nothing about zzz");
  });
});
