import { describe, expect, it } from "vitest";
import { buildHistory, digestOf } from "../shared/history";

const msg = (i: number, role: "user" | "assistant" = i % 2 ? "assistant" : "user", text = `message ${i}`) => ({ role, text, kind: "text" });

describe("chat history sent to the AI", () => {
  it("keeps only the recent messages plus a digest of earlier questions", () => {
    const list = Array.from({ length: 40 }, (_, i) => msg(i));
    const h = buildHistory(list);
    expect(h.length).toBe(10);
    expect(String(h[0].content)).toContain("Earlier in this chat");
    expect(String(h[h.length - 1].content)).toContain("message 39");
  });
  it("sends everything when the chat is short, with no digest", () => {
    const h = buildHistory([msg(0), msg(1), msg(2)]);
    expect(h.length).toBe(3);
    expect(String(h[0].content)).not.toContain("Earlier");
  });
  it("trims very long assistant replies and ignores tool/error rows", () => {
    const h = buildHistory([msg(0), { role: "assistant", text: "x".repeat(5000), kind: "text" }, { role: "assistant", text: "oops", kind: "error" }]);
    expect(h.length).toBe(2);
    expect(String(h[1].content).length < 710).toBe(true);
  });
  it("digest is short", () => {
    expect(digestOf(Array.from({ length: 30 }, (_, i) => msg(i * 2))).length < 900).toBe(true);
  });
});
