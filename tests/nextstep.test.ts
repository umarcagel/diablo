import { describe, expect, it } from "vitest";
import { nextFor, nextText, steps } from "../shared/brain/nextstep";

const MIN = 60_000, DAY = 86_400_000;
const ev = (t: string, at: number) => ({ t, ex: t + " please", at, min: 0 });
const days = (n: number, start = 10 * DAY) => Array.from({ length: n }, (_, i) => [ev("weather", start + i * DAY), ev("alarms", start + i * DAY + 2 * MIN)]).flat();

describe("next step", () => {
  it("counts pairs and how often the first one was asked", () => {
    const s = steps(days(5));
    const w = s.find((x) => x.from === "weather" && x.to === "alarms")!;
    expect(w.pairs).toBe(5);
    expect(w.total).toBe(5);
  });
  it("offers the usual next step right after the first", () => {
    const events = [...days(5), ev("weather", 20 * DAY)];
    const s = nextFor(events, {}, 20 * DAY + MIN);
    expect(s?.to).toBe("alarms");
    expect(nextText(s!)).toContain("5 of 6 times");
  });
  it("does not offer with too few pairs or too low a share", () => {
    expect(nextFor([...days(3), ev("weather", 20 * DAY)], {}, 20 * DAY + MIN)).toBeNull();
    const mixed = [...days(4), ...Array.from({ length: 8 }, (_, i) => ev("weather", 30 * DAY + i * DAY)), ev("weather", 50 * DAY)];
    expect(nextFor(mixed, {}, 50 * DAY + MIN)).toBeNull();
  });
  it("does not offer when the first request is old, or was offered lately", () => {
    const events = [...days(5), ev("weather", 20 * DAY)];
    expect(nextFor(events, {}, 20 * DAY + 10 * MIN)).toBeNull();
    expect(nextFor(events, { "weather>alarms": 20 * DAY - DAY }, 20 * DAY + MIN)).toBeNull();
    expect(nextFor(events, { "weather>alarms": 20 * DAY - 5 * DAY }, 20 * DAY + MIN)?.to).toBe("alarms");
  });
  it("pairs far apart do not count", () => {
    const far = Array.from({ length: 6 }, (_, i) => [ev("a", 10 * DAY + i * DAY), ev("b", 10 * DAY + i * DAY + 40 * MIN)]).flat();
    expect(steps(far).some((x) => x.from === "a" && x.to === "b")).toBe(false);
  });
});
