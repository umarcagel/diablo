import { describe, expect, it } from "vitest";
import { rememberable, resolveFollowUp, swap } from "../shared/followup";

const at = 1_000_000;
const L = (text: string) => ({ text, at });
const r = (t: string, prev: string, dt = 60_000) => resolveFollowUp(t, L(prev), at + dt);
describe("follow-ups", () => {
  it("a new day replaces the old day or is added", () => {
    expect(r("and tomorrow?", "what is the weather today")).toBe("what is the weather tomorrow");
    expect(r("what about tomorrow", "weather in Lagos")).toBe("weather in Lagos tomorrow");
  });
  it("a clock time replaces the clock time", () => {
    expect(r("and 7 pm?", "set an alarm for 6 am")).toBe("set an alarm for 7 pm");
    expect(r("and 7?", "set an alarm for 6 am")).toBe("set an alarm for 7 am");
    expect(r("how about 7:30 pm", "remind me at 5 pm to call mum")).toBe("remind me at 7:30 pm to call mum");
  });
  it("a place or name replaces the last 'in/for/with' part", () => {
    expect(r("and in Abuja?", "weather in Lagos")).toBe("weather in Abuja");
    expect(r("do the same for Mary", "find the number for John")).toBe("find the number for Mary");
    expect(r("same with Kano", "weather in Lagos")).toBe("weather in Kano");
  });
  it("again repeats the last request", () => {
    expect(r("again", "turn the torch on")).toBe("turn the torch on");
    expect(r("do that again", "show my alarms")).toBe("show my alarms");
  });
  it("is not a follow-up when it is old, long, or has nothing before it", () => {
    expect(r("and tomorrow", "weather today", 16 * 60_000)).toBeNull();
    expect(resolveFollowUp("and tomorrow", null, at)).toBeNull();
    expect(r("and what about the whole thing we talked about before", "weather")).toBeNull();
    expect(r("set an alarm for 7", "weather")).toBeNull();
  });
  it("only real requests are remembered", () => {
    expect(rememberable("weather in Lagos")).toBe(true);
    expect(rememberable("thanks")).toBe(false);
    expect(rememberable("yes please")).toBe(false);
    expect(swap("weather", "Paris")).toBe("weather Paris");
  });
});
