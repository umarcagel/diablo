import { describe, expect, it } from "vitest";
import { chooseApp } from "../shared/guardian";
import { confirmSafely } from "../lib/confirm";
import { guardTurn } from "../lib/turn-guard";
import { readFileSync } from "node:fs";

const apps = (...n: string[]) => n.map((name) => ({ pkg: `pkg.${name.toLowerCase().replace(/\W/g, "")}`, name }));

describe("choosing the app the person meant", () => {
  it("an exact name wins over a longer one that merely contains it", () => {
    const r = chooseApp("Chrome", apps("Chrome Customizations", "Chrome"));
    expect("app" in (r as object) && (r as { app: { name: string } }).app.name).toBe("Chrome");
  });
  it("a package name works", () => {
    expect((chooseApp("pkg.chrome", apps("Chrome Customizations", "Chrome")) as { app: { name: string } }).app.name).toBe("Chrome");
  });
  it("one match is used; several unclear matches are asked about", () => {
    expect("app" in (chooseApp("you", apps("YouTube")) as object)).toBe(true);
    const r = chooseApp("google", apps("Google Maps", "Google Drive", "Gmail")) as { ask: string[] };
    expect(r.ask.length).toBe(2);
    expect(r.ask.includes("Google Maps")).toBe(true);
  });
  it("starts-with beats contains, nothing gives null", () => {
    expect((chooseApp("face", apps("Facebook", "Surface Duo tools")) as { app: { name: string } }).app.name).toBe("Facebook");
    expect(chooseApp("", apps("A"))).toBe(null);
    expect(chooseApp("x", [])).toBe(null);
  });
  it("the Android side sorts best matches first", () => {
    const kt = readFileSync(`${process.cwd()}/modules/diablo-alarm/android/src/main/java/expo/modules/diabloalarm/Guardian.kt`, "utf8");
    expect(kt.includes("sortedWith(compareBy<Facts>")).toBe(true);
  });
});

describe("approval box that cannot hang", () => {
  const timers = () => {
    const list: { cb: () => void; ms: number; live: boolean }[] = [];
    return { list, setTimer: (cb: () => void, ms: number) => (list.push({ cb, ms, live: true }), list.length - 1), clearTimer: (t: unknown) => { list[t as number].live = false; } };
  };
  it("shows right away when Diablo is on screen", async () => {
    const t = timers();
    expect(await confirmSafely("ok?", { show: async () => true, isActive: () => true, onceActive: () => () => {}, ...t })).toBe(true);
  });
  it("waits for the person to come back before showing the box", async () => {
    const t = timers();
    let active = false;
    let back: () => void = () => {};
    let shown = 0;
    const p = confirmSafely("ok?", { show: async () => (shown++, true), isActive: () => active, onceActive: (cb) => ((back = cb), () => {}), ...t });
    await Promise.resolve();
    expect(shown).toBe(0);
    active = true;
    back();
    expect(await p).toBe(true);
    expect(shown).toBe(1);
  });
  it("gives up with no if they never come back, or never answer", async () => {
    const t = timers();
    const a = confirmSafely("ok?", { show: async () => true, isActive: () => false, onceActive: () => () => {}, ...t });
    t.list[0].cb();
    expect(await a).toBe(false);
    const t2 = timers();
    const b = confirmSafely("ok?", { show: () => new Promise<boolean>(() => {}), isActive: () => true, onceActive: () => () => {}, ...t2 });
    t2.list[0].cb();
    expect(await b).toBe(false);
  });
});

describe("a turn that cannot hang the app", () => {
  const timers = () => {
    const list: { cb: () => void; live: boolean }[] = [];
    return { list, setTimer: (cb: () => void) => (list.push({ cb, live: true }), list.length - 1), clearTimer: (t: unknown) => { list[t as number].live = false; } };
  };
  it("normal work passes through", async () => {
    const g = guardTurn(Promise.resolve(5), timers());
    expect(await g.result).toEqual({ ok: true, value: 5 });
  });
  it("Stop frees the app even if the work never finishes", async () => {
    const g = guardTurn(new Promise<number>(() => {}), timers());
    g.stop();
    expect(await g.result).toEqual({ ok: false, reason: "stopped" });
  });
  it("no sign of progress for too long frees the app; progress starts the count again", async () => {
    const t = timers();
    const g = guardTurn(new Promise<number>(() => {}), t);
    g.touch();
    expect(t.list[0].live).toBe(false); // the first timer was replaced by a new one
    t.list[1].cb();
    expect(await g.result).toEqual({ ok: false, reason: "timeout" });
  });
  it("work that fails after it was given up on is not an unhandled error", async () => {
    let fail: (e: Error) => void = () => {};
    const g = guardTurn(new Promise<number>((_, rej) => (fail = rej)), timers());
    g.stop();
    await g.result;
    fail(new Error("late"));
    await new Promise((r) => setTimeout(r, 5));
    expect(true).toBe(true);
  });
  it("the main screen has a Stop button while working", () => {
    const src = readFileSync(`${process.cwd()}/app/(tabs)/index.tsx`, "utf8");
    expect(src.includes('accessibilityLabel="Stop"')).toBe(true);
    expect(src.includes("guardTurn(runTurnInner")).toBe(true);
  });
});

describe("one app's settings at a time", () => {
  it("opens the right app, then refuses a second one in the same turn", async () => {
    const opened: string[] = [];
    (globalThis as unknown as { expo: unknown }).expo = {
      modules: {
        DiabloAlarm: {
          guardianCheckApp: (q: string) => JSON.stringify({ apps: q.toLowerCase() === "chrome" ? [{ pkg: "com.android.chrome", name: "Chrome" }, { pkg: "com.google.android.apps.chrome", name: "Chrome Customizations" }] : [{ pkg: "com.x", name: "X" }] }),
          openAppSettings: (pkg: string) => (opened.push(pkg), true),
        },
      },
    };
    const { runGuardianTool, resetAppInfoGuard } = await import("../lib/device-tools-guardian");
    resetAppInfoGuard();
    const yes = async () => true;
    const first = await runGuardianTool("guardian_open_app_settings", { app: "Chrome" }, yes, "turn-1");
    expect(first.ok).toBe(true);
    expect(opened).toEqual(["com.android.chrome"]);
    const second = await runGuardianTool("guardian_open_app_settings", { app: "X" }, yes, "turn-1");
    expect(second.ok).toBe(false);
    expect(opened.length).toBe(1);
    // after the person comes back and says "next", it is a new turn
    const third = await runGuardianTool("guardian_open_app_settings", { app: "X" }, yes, "turn-2");
    expect(third.ok).toBe(true);
    expect(opened).toEqual(["com.android.chrome", "com.x"]);
  });
});
