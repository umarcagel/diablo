import { describe, expect, it } from "vitest";
import { MAX_PINS, parsePins, togglePin } from "../shared/pins";

const msg = (id: string) => ({ id, text: `text ${id}`, role: "assistant" as const });
describe("pins", () => {
  it("toggles on and off, newest first", () => {
    let p = togglePin([], msg("a"));
    p = togglePin(p, msg("b"));
    expect(p.map((x) => x.id)).toEqual(["b", "a"]);
    expect(togglePin(p, msg("a")).map((x) => x.id)).toEqual(["b"]);
  });
  it("is capped and tolerates damage", () => {
    let p: ReturnType<typeof togglePin> = [];
    for (let i = 0; i < MAX_PINS + 5; i++) p = togglePin(p, msg(`m${i}`));
    expect(p).toHaveLength(MAX_PINS);
    expect(parsePins("x")).toEqual([]);
    expect(parsePins([{ id: 1 }, null])).toEqual([]);
  });
});
