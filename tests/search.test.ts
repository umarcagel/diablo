import { describe, expect, it } from "vitest";
import { relevance, stem, withinOneEdit } from "../shared/search";

describe("forgiving search", () => {
  it("ignores plurals and endings", () => {
    expect(stem("Landlords")).toBe("landlord");
    expect(relevance("My landlord is called Mr Bello", "landlords")).toBeGreaterThan(0);
    expect(relevance("I am running every morning", "run")).toBeGreaterThan(0);
  });
  it("matches word beginnings and small typos", () => {
    expect(relevance("My dentist appointment is on Friday", "dent")).toBeGreaterThan(0);
    expect(relevance("My dentist appointment is on Friday", "dentst")).toBeGreaterThan(0);
    expect(withinOneEdit("friday", "firday")).toBe(true);
    expect(withinOneEdit("friday", "monday")).toBe(false);
  });
  it("prefers exact phrases and returns 0 for unrelated text", () => {
    const a = relevance("Rent is due on the first of the month", "rent due");
    const b = relevance("Due to rain, the rent talk was cancelled", "rent due");
    expect(a).toBeGreaterThan(0);
    expect(a >= b).toBe(true);
    expect(relevance("I like green tea", "landlord")).toBe(0);
  });
  it("ignores filler words", () => {
    expect(relevance("I like green tea", "what did I say about the")).toBe(0);
  });
});
