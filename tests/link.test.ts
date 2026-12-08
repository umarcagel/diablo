import { describe, expect, it } from "vitest";
import { fileNameOf, formatCode, humanSize, isShared, isValidCode, mergeReceived, normalizeCode, parseConfig, parseNearby, parseReceived, percent, titleOf, toggleShared } from "../shared/link";

describe("pairing codes", () => {
  it("formats, normalises and validates", () => {
    expect(formatCode("k7m29qpx")).toBe("K7M2-9QPX");
    expect(normalizeCode(" k7m2-9qpx ")).toBe("K7M29QPX");
    expect(isValidCode("K7M2-9QPX")).toBe(true);
    expect(isValidCode("K7M2-9QP")).toBe(false);
    expect(isValidCode("0000-0000")).toBe(false);
  });
});

describe("config", () => {
  it("never needs secrets and survives junk", () => {
    expect(parseConfig("nope").peers).toEqual([]);
    const c = parseConfig('{"name":"A06","on":true,"roots":["/x"],"peers":[{"pid":"ab","name":"A13","host":"1.2.3.4","port":8765},{"x":1}]}');
    expect(c.peers.length).toBe(1);
    expect(c.on).toBe(true);
    expect(parseNearby('[{"host":"1.1.1.1","port":8765,"name":"A13","pairing":true},{}]').length).toBe(1);
  });
  it("toggles shared folders", () => {
    let r: string[] = [];
    r = toggleShared(r, "downloads", true);
    expect(isShared(r, "downloads")).toBe(true);
    r = toggleShared(r, "downloads", false);
    expect(r).toEqual([]);
    expect(toggleShared(r, "bogus", true)).toEqual([]);
  });
});

describe("received items", () => {
  it("adds newest first, skips pairing notices and caps the list", () => {
    const list = mergeReceived([], [{ kind: "note", title: "Hi", text: "body", ts: 1, from: "A13" }, { kind: "paired", title: "x" }, { kind: "file", title: "a.pdf", path: "/d/a.pdf", size: 5, ts: 2 }]);
    expect(list.map((x) => x.kind)).toEqual(["file", "note"]);
    const big = mergeReceived(list, Array.from({ length: 250 }, (_, i) => ({ kind: "text", ts: i })));
    expect(big.length).toBe(200);
    expect(parseReceived("junk")).toEqual([]);
    expect(parseReceived(JSON.stringify(list)).length).toBe(2);
  });
});

describe("small helpers", () => {
  it("sizes, percent, titles, names", () => {
    expect(humanSize(500)).toBe("500 B");
    expect(humanSize(1536)).toBe("1.5 KB");
    expect(humanSize(5 * 1024 * 1024 * 1024)).toBe("5.0 GB");
    expect(percent(50, 200)).toBe(25);
    expect(percent(5, 0)).toBe(0);
    expect(titleOf("\n  Hello world\nmore")).toBe("Hello world");
    expect(fileNameOf("/a/b/c.txt")).toBe("c.txt");
  });
});
