import { describe, expect, it } from "vitest";
import { lineFor, openLine, tapLine, tick, type Session } from "../shared/smooth";

const run = (times: number[]) => { let s: Session | null = null; let done: Session | null = null; for (const t of times) { const r = tick(s, t); s = r.s; done = r.done ?? done; } return { s: s!, done }; };
describe("smoothness meter", () => {
  it("smooth scrolling gives no line", () => {
    const { s } = run(Array.from({ length: 60 }, (_, i) => i * 16));
    expect(lineFor(s, "Files")).toBeNull();
  });
  it("several long pauses give one plain line with numbers only", () => {
    const times: number[] = [];
    let t = 0;
    for (let i = 0; i < 40; i++) { t += i % 8 === 0 ? 300 : 16; times.push(t); }
    const l = lineFor(run(times).s, "Files")!;
    expect(l).toContain("stuttered");
    expect(l).toContain("300 ms");
  });
  it("a long silence starts a new session and hands back the old one", () => {
    const { done, s } = run([0, 16, 32, 5000]);
    expect(done?.events).toBe(3);
    expect(s.events).toBe(1);
  });
  it("only a slow open is worth saying", () => {
    expect(openLine("picture", 300)).toBeNull();
    expect(openLine("video", 1500)).toContain("1.5 s");
  });
  it("a tap is only worth a line when the app made it wait", () => {
    expect(tapLine(40, "Files")).toBeNull();
    expect(tapLine(400, "Files")).toContain("400 ms");
    expect(tapLine(400, "Files")).toContain("Files");
  });
});
