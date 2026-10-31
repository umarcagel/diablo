import { describe, expect, it } from "vitest";
import { CalcError, evaluate, formatResult } from "../shared/calc";

const calc = (s: string) => formatResult(evaluate(s));

describe("safe calculator", () => {
  it("handles precedence and parentheses", () => {
    expect(calc("2 + 3 * 4")).toBe("14");
    expect(calc("(2 + 3) * 4")).toBe("20");
    expect(calc("(1250 * 12) / 4")).toBe("3750");
  });
  it("treats power as right associative and binding tighter than unary minus", () => {
    expect(calc("2 ^ 3 ^ 2")).toBe("512");
    expect(calc("-2 ^ 2")).toBe("-4");
    expect(calc("2 ^ -1")).toBe("0.5");
  });
  it("supports postfix percent, functions and constants", () => {
    expect(calc("15% * 200")).toBe("30");
    expect(calc("sqrt(144) + abs(-3)")).toBe("15");
    expect(calc("max(1, 200, 7)")).toBe("200");
    expect(calc("mod(10, 3)")).toBe("1");
    expect(calc("round(pi * 100)")).toBe("314");
  });
  it("hides floating point noise", () => {
    expect(calc("0.1 + 0.2")).toBe("0.3");
  });
  it("rejects code, unknown names, and bad input", () => {
    for (const bad of [
      "process.exit()",
      "constructor",
      "1; 2",
      "alert(1)",
      "2 +",
      "(1",
      "1 / 0",
      "",
      "sqrt(1, 2)",
      "1..2",
      "`x`",
    ]) {
      expect(() => evaluate(bad)).toThrow(CalcError);
    }
  });
  it("bounds length and nesting", () => {
    expect(() => evaluate("1+".repeat(150) + "1")).toThrow(CalcError);
    expect(() => evaluate("(".repeat(60) + "1" + ")".repeat(60))).toThrow(CalcError);
  });
  it("rejects non finite results", () => {
    expect(() => evaluate("10 ^ 1000")).toThrow(CalcError);
  });
});
