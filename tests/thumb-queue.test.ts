import { describe, expect, it } from "vitest";
import { LifoQueue } from "../shared/thumb-queue";

const gate = () => { let open!: () => void; const p = new Promise<void>((r) => { open = r; }); return { p, open }; };
describe("thumbnail line", () => {
  it("runs only a few at once, newest first", async () => {
    const q = new LifoQueue<string>(2);
    const order: string[] = [];
    const g = gate();
    const job = (n: string) => async () => { order.push(n); await g.p; return n; };
    const hs = ["a", "b", "c", "d"].map((n) => q.add(n, job(n)));
    await Promise.resolve(); await Promise.resolve();
    expect(order).toEqual(["d", "c"]); // the newest two started
    g.open();
    expect(await Promise.all(hs.map((h) => h.promise))).toEqual(["a", "b", "c", "d"]);
    expect(order).toEqual(["d", "c", "b", "a"]);
  });
  it("a cancelled job that has not started never runs", async () => {
    const q = new LifoQueue<string>(1);
    const g = gate();
    let ran = false;
    const first = q.add("x", async () => { await g.p; return "x"; });
    const second = q.add("y", async () => { ran = true; return "y"; });
    second.cancel();
    g.open();
    expect(await first.promise).toBe("x");
    expect(await second.promise).toBeNull();
    expect(ran).toBe(false);
  });
  it("the same key shares one job, and cancel only counts when everyone cancelled", async () => {
    const q = new LifoQueue<number>(1);
    const g = gate();
    let runs = 0;
    q.add("busy", async () => { await g.p; return 0; });
    const a = q.add("k", async () => { runs++; return 1; });
    const b = q.add("k", async () => { runs++; return 2; });
    a.cancel();
    g.open();
    expect(await b.promise).toBe(1);
    expect(runs).toBe(1);
  });
  it("a failing job gives null and the line keeps going", async () => {
    const q = new LifoQueue<string>(1);
    const bad = q.add("bad", async () => { throw new Error("x"); });
    const ok = q.add("ok", async () => "fine");
    expect(await bad.promise).toBeNull();
    expect(await ok.promise).toBe("fine");
  });
});
