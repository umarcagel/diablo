import { describe, expect, it } from "vitest";
import { createNoteFiles, keyedAdapter, type FS } from "../shared/note-files";

function memFs(): FS & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    read: async (p) => files.get(p) ?? null,
    write: async (p, t) => void files.set(p, t),
    move: async (a, b) => {
      const v = files.get(a);
      if (v === undefined) throw new Error("missing");
      files.delete(a);
      files.set(b, v);
    },
    remove: async (p) => void files.delete(p),
    list: async (d) => [...files.keys()].filter((k) => k.startsWith(`${d}/`) && !k.slice(d.length + 1).includes("/")).map((k) => k.slice(d.length + 1)),
    ensureDir: async () => undefined,
  };
}
const note = (id: string, text = "hello") => ({ id, text, title: id });
const D = "notes2";
const fails = async (job: () => Promise<unknown>): Promise<boolean> => {
  try {
    await job();
    return false;
  } catch {
    return true;
  }
};

describe("note files", () => {
  it("moves the old single value into files and keeps the old value untouched", async () => {
    const fs = memFs();
    const legacy = JSON.stringify([note("a"), note("b", "x".repeat(5000))]);
    const nf = createNoteFiles(fs, D, async () => legacy);
    const out = JSON.parse((await nf.load())!);
    expect(out.map((n: { id: string }) => n.id)).toEqual(["a", "b"]);
    expect(fs.files.get(`${D}/_migrated`)).toBe("2");
    expect(fs.files.has(`${D}/n-a.json`)).toBe(true);
  });
  it("starts empty when there was nothing before", async () => {
    const nf = createNoteFiles(memFs(), D, async () => null);
    expect(await nf.load()).toBeNull();
  });
  it("refuses to switch anything when the old value cannot be read", async () => {
    const fs = memFs();
    const nf = createNoteFiles(fs, D, async () => {
      throw new Error("Row too big");
    });
    expect(await fails(() => nf.load())).toBe(true);
    expect(await fails(() => nf.save("[]"))).toBe(true);
    expect(fs.files.size).toBe(0);
  });
  it("saves only changed notes and keeps order", async () => {
    const fs = memFs();
    const nf = createNoteFiles(fs, D, async () => JSON.stringify([note("a"), note("b")]));
    await nf.load();
    await nf.save(JSON.stringify([note("b"), note("a", "changed"), note("c")]));
    const out = JSON.parse((await nf.load())!);
    expect(out.map((n: { id: string }) => n.id)).toEqual(["b", "a", "c"]);
    expect(out[1].text).toBe("changed");
  });
  it("never deletes a note that leaves the list: it moves to removed", async () => {
    const fs = memFs();
    const nf = createNoteFiles(fs, D, async () => JSON.stringify([note("a"), note("b")]), () => 42);
    await nf.load();
    await nf.save(JSON.stringify([note("a")]));
    expect([...fs.files.keys()].some((k) => k.startsWith(`${D}/removed/b-`))).toBe(true);
    expect(JSON.parse((await nf.load())!)).toHaveLength(1);
  });
  it("a second reader sees changes made elsewhere", async () => {
    const fs = memFs();
    const one = createNoteFiles(fs, D, async () => null);
    const two = createNoteFiles(fs, D, async () => null);
    await one.load();
    await two.load();
    await one.save(JSON.stringify([note("z")]));
    expect(JSON.parse((await two.load())!)[0].id).toBe("z");
  });
  it("handles odd ids and big notes", async () => {
    const fs = memFs();
    const nf = createNoteFiles(fs, D, async () => null);
    await nf.load();
    await nf.save(JSON.stringify([note("a/b:c", "y".repeat(3_000_000))]));
    expect(JSON.parse((await nf.load())!)[0].text.length).toBe(3_000_000);
  });
  it("rejects text that is not a list of notes", async () => {
    const nf = createNoteFiles(memFs(), D, async () => null);
    expect(await fails(() => nf.save("{}"))).toBe(true);
  });
  it("files an object keyed by id and puts it back", async () => {
    const obj = { n1: [{ at: "t", title: "a", text: "x".repeat(10) }], n2: [{ at: "t", title: "b", text: "y" }] };
    const nf = createNoteFiles(memFs(), D, async () => keyedAdapter.toList(JSON.stringify(obj)));
    const back = JSON.parse(keyedAdapter.fromList((await nf.load())!));
    expect(back).toEqual(obj);
  });
});
