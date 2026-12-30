import { Buffer } from "node:buffer";
import { describe, expect, it } from "vitest";
import { Utf8Stream, base64ToBytes } from "../shared/utf8-chunks";

const text = "Hello, Ọlá! Ẹ kú àbọ̀ 🙂 日本語 naïve café — ok";
describe("utf8 pieces", () => {
  it("base64 gives the same bytes", () => {
    const b = Buffer.from(text, "utf8");
    expect(Array.from(base64ToBytes(b.toString("base64")))).toEqual(Array.from(b));
    expect(base64ToBytes("").length).toBe(0);
  });
  it("any cut point gives back the exact text", () => {
    const b = new Uint8Array(Buffer.from(text, "utf8"));
    for (let cut = 0; cut <= b.length; cut++) {
      const s = new Utf8Stream();
      expect(s.push(b.subarray(0, cut)) + s.push(b.subarray(cut)) + s.end()).toBe(text);
    }
  });
  it("many tiny pieces still give the exact text", () => {
    const b = new Uint8Array(Buffer.from(text.repeat(5), "utf8"));
    const s = new Utf8Stream();
    let out = "";
    for (let i = 0; i < b.length; i += 2) out += s.push(b.subarray(i, i + 2));
    expect(out + s.end()).toBe(text.repeat(5));
  });
  it("a broken ending becomes one replacement mark, not a crash", () => {
    const s = new Utf8Stream();
    expect(s.push(new Uint8Array([0x41, 0xe6]))).toBe("A");
    expect(s.end()).toBe("\uFFFD");
  });
});
