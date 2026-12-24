import { describe, expect, it } from "vitest";
import { fileNameOf, formatCode, humanSize, isShared, isValidCode, mergeReceived, normalizeCode, parseConfig, parseNearby, parseReceived, percent, titleOf, toggleShared, buildSnapshot, planNoteEdit, shareOn, cmdsOn, keyPackage, formatPin, SHARE_CHOICES, parseScan, phoneQrText, destFolder, folderUri, transferId, parseQueue, queueLine, whenLine, updateVersionOf, autoTargets, toggleTarget, autoLabel } from "../shared/link";

describe("pairing codes", () => {
  it("formats, normalises and validates", () => {
    expect(formatCode("k7m29qpx")).toBe("K7M29QPX");
    expect(formatCode("K7M2-9QPX")).toBe("K7M29QPX");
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
  it("adds newest first, skips pairing notices and never cuts the list", () => {
    const list = mergeReceived([], [{ kind: "note", title: "Hi", text: "body", ts: 1, from: "A13" }, { kind: "paired", title: "x" }, { kind: "file", title: "a.pdf", path: "/d/a.pdf", size: 5, ts: 2 }]);
    expect(list.map((x) => x.kind)).toEqual(["file", "note"]);
    const big = mergeReceived(list, Array.from({ length: 250 }, (_, i) => ({ kind: "text", ts: i })));
    expect(big.length).toBe(252);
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

describe("PC page and always-connected", () => {
  it("snapshot hides deleted notes, pins first, only open tasks", () => {
    const snap = JSON.parse(
      buildSnapshot(
        [{ text: "a", createdAt: 1 }, { text: "gone", createdAt: 2, deletedAt: 5 }, { title: "pin", text: "p", createdAt: 0, pinned: true }],
        [{ title: "t1", done: false, createdAt: 1 }, { title: "t2", done: true, createdAt: 2 }, { title: "t3", done: false, dropped: true, createdAt: 3 }],
        99,
      ),
    );
    expect(snap.notes.length).toBe(2);
    expect(snap.notes[0].title).toBe("pin");
    expect(snap.tasks.map((t: { title: string }) => t.title)).toEqual(["t1"]);
  });
  it("snapshot hides locked and archived notes, lists alarms, and can be switched off", () => {
    const snap = JSON.parse(buildSnapshot([{ text: "a", createdAt: 1 }, { text: "secret", createdAt: 2, locked: true }, { text: "old", createdAt: 3, archivedAt: 4 }], [], 9, { alarms: [{ id: "x", hour: 6, minute: 5, label: "Run", enabled: true }] }));
    expect(snap.notes.length).toBe(1);
    expect(snap.alarms[0].time).toBe("06:05");
    const off = JSON.parse(buildSnapshot([{ text: "a", createdAt: 1 }], [{ title: "t", done: false, createdAt: 1 }], 9, { off: true }));
    expect(off.off).toBe(true);
    expect(off.notes.length).toBe(0);
  });
  it("note edits from a computer never overwrite newer phone edits", () => {
    expect(planNoteEdit(undefined, 5)).toBe("missing");
    expect(planNoteEdit({ updatedAt: 5000 }, 5000)).toBe("update");
    expect(planNoteEdit({ updatedAt: 9000 }, 5000)).toBe("copy");
    expect(planNoteEdit({ updatedAt: 9000 }, undefined)).toBe("update");
    expect(shareOn(null)).toBe(true);
    expect(shareOn("0")).toBe(false);
  });
  it("formats the PIN and offers Everything", () => {
    expect(formatPin("123456")).toBe("123456");
    expect(formatPin("123 456")).toBe("123456");
    expect(SHARE_CHOICES.some((c) => c.id === "all" && c.path === "/storage/emulated/0")).toBe(true);
  });
  it("parses PCs", () => {
    expect(parseConfig('{"pcs":[{"id":"x","name":"Desk","seen":3}]}').pcs[0].name).toBe("Desk");
    expect(parseConfig("bad").pcs).toEqual([]);
  });
});

describe("QR scans", () => {
  it("reads a PC token", () => {
    expect(parseScan("diablo://pc?t=0123456789abcdef0123456789abcdef")).toEqual({ kind: "pc", token: "0123456789abcdef0123456789abcdef" });
    expect(parseScan("diablo://pc?t=short")).toBeNull();
  });
  it("reads a phone code and rejects junk", () => {
    expect(parseScan(phoneQrText("192.168.1.5", 8765, "k7m2-9qpx"))).toEqual({ kind: "phone", host: "192.168.1.5", port: 8765, code: "K7M29QPX" });
    expect(parseScan("diablo://phone?h=evil.com&p=1&c=K7M29QPX")).toBeNull();
    expect(parseScan("https://example.com")).toBeNull();
  });
});

describe("where files go", () => {
  it("sorts by type, or keeps one folder", () => {
    expect(destFolder("a.JPG", true)).toBe("/storage/emulated/0/Pictures/Diablo Link");
    expect(destFolder("a.mp4", true)).toBe("/storage/emulated/0/Movies/Diablo Link");
    expect(destFolder("a.mp3", true)).toBe("/storage/emulated/0/Music/Diablo Link");
    expect(destFolder("a.pdf", true)).toBe("/storage/emulated/0/Download/Diablo Link");
    expect(destFolder("a.jpg", false)).toBe("/storage/emulated/0/Download/Diablo Link");
    expect(destFolder("noext", true)).toBe("/storage/emulated/0/Download/Diablo Link");
  });
  it("builds a file-manager link", () => {
    expect(folderUri("/storage/emulated/0/Download/Diablo Link")).toBe("content://com.android.externalstorage.documents/document/primary%3ADownload%2FDiablo%20Link");
  });
  it("defaults to sorted", () => {
    expect(parseConfig("{}").sort).toBe(true);
    expect(parseConfig('{"sort":false}').sort).toBe(false);
  });
});

describe("resuming", () => {
  it("makes a stable id only when the change time is known", () => {
    const a = transferId("p1", "", "a.zip", 100, 5);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(transferId("p1", "", "a.zip", 100, 5));
    expect(a).not.toBe(transferId("p1", "", "a.zip", 101, 5));
    expect(a).not.toBe(transferId("p2", "", "a.zip", 100, 5));
    expect(transferId("p1", "", "a.zip", 100, 0)).toBe("");
  });
});

describe("send list", () => {
  it("reads the native list and describes each line", () => {
    const q = parseQueue(JSON.stringify([{ id: "a", pid: "p", kind: "file", title: "x.zip", size: 5, state: "waiting", error: "", tries: 2, created: 1000 }, { id: "b", kind: "item", title: "n", state: "failed", error: "Gone" }]));
    expect(q.length).toBe(2);
    expect(queueLine(q[0], "Tecno", 1000 + 2 * 86400000)).toBe("Waiting for Tecno · keeps trying until it is sent");
    expect(queueLine({ ...q[0], state: "sending" }, "Tecno")).toBe("Sending to Tecno…");
    expect(queueLine(q[1], "Tecno")).toBe("Gone");
    expect(parseQueue("bad")).toEqual([]);
  });
});

describe("whenLine and updateVersionOf", () => {
  it("formats arrival times", () => {
    const now = new Date(2026, 11, 11, 12, 0).getTime();
    expect(whenLine(new Date(2026, 11, 11, 8, 5).getTime(), now)).toBe("Today 08:05");
    expect(whenLine(new Date(2026, 11, 10, 23, 9).getTime(), now)).toBe("Yesterday 23:09");
    expect(whenLine(new Date(2026, 11, 3, 16, 20).getTime(), now)).toBe("3 Dec 2026, 16:20");
    expect(whenLine(0, now)).toBe("");
  });
  it("recognises a Diablo update file by name", () => {
    expect(updateVersionOf("Diablo-3.2.0.apk")).toBe("3.2.0");
    expect(updateVersionOf("Diablo-3.2.0 (1).apk")).toBe("3.2.0");
    expect(updateVersionOf("app-release.apk")).toBe("");
  });
});

describe("computer commands and key package", () => {
  it("commands are off unless switched on, and keys keep a small fixed shape", () => {
    expect(cmdsOn(null)).toBe(false);
    expect(cmdsOn("1")).toBe(true);
    const k = JSON.parse(keyPackage([{ id: "groq", apiKey: "gsk_x", model: "m" }, { id: "", apiKey: "y" }, { id: "gemini", apiKey: "" }]));
    expect(k.providers.length).toBe(1);
    expect(Object.keys(k.providers[0]).sort()).toEqual(["apiKey", "id", "model"]);
    expect(JSON.parse(buildSnapshot([], [], 1, { cmds: true })).cmds).toBe(true);
  });
});

describe("screenshots to chosen devices", () => {
  const peers = [{ pid: "a", name: "SM-A135F", host: "", port: 1 }, { pid: "b", name: "My PC", host: "", port: 1 }, { pid: "c", name: "Other", host: "", port: 1 }];
  it("sends to everyone until a choice is made, then only to the ticked ones", () => {
    expect(autoTargets(null, peers).map((p) => p.pid)).toEqual(["a", "b", "c"]);
    expect(autoTargets(["a", "b"], peers).map((p) => p.pid)).toEqual(["a", "b"]);
    expect(autoTargets([], peers)).toEqual([]);
  });
  it("ticks and unticks, and never adds a device paired later by itself", () => {
    expect(toggleTarget(["a", "b"], peers, "b")).toEqual(["a"]);
    expect(toggleTarget(["a"], peers, "c")).toEqual(["a", "c"]);
    const later = [...peers, { pid: "d", name: "New", host: "", port: 1 }];
    expect(autoTargets(["a", "b", "c"], later).map((p) => p.pid)).toEqual(["a", "b", "c"]);
  });
  it("says what goes where", () => {
    expect(autoLabel("off", null, peers)).toMatch(/^Off/);
    expect(autoLabel("shots", ["a", "b"], peers)).toBe("Screenshots → SM-A135F, My PC");
    expect(autoLabel("all", [], peers)).toBe("Screenshots and photos → no device chosen");
  });
});
