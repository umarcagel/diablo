import { describe, expect, it } from "vitest";
import { parsePhone } from "../shared/offline";
import { describeApp, describeHealth, describeHeavy, describeHistory, describeScan, describeStorageApps, describeWatch } from "../shared/guardian";
import { allowedToolsFor } from "../shared/skills";
import { getTool } from "../shared/agent-tools";

const app = (name: string, score: number, reasons: string[], installer = "") => ({ pkg: `p.${name}`, name, score, level: (score >= 50 ? "high" : score >= 25 ? "medium" : "low") as "high" | "medium" | "low", reasons, installer });

describe("guardian formatting", () => {
  it("describes a scan and keeps the not-a-verdict warning", () => {
    const text = describeScan({ apps: [app("Evil", 72, ["Can read or send text messages", "Not installed from an app store"]), app("Fine", 5, [])], scanned: 40, high: 1, medium: 0 });
    expect(text.includes("Checked 40 apps")).toBe(true);
    expect(text.includes("Evil: HIGH risk (72/100)")).toBe(true);
    expect(text.includes("Fine")).toBe(false);
    expect(text.includes("not proof")).toBe(true);
    expect(describeScan({ apps: [app("Fine", 5, [])], scanned: 10 }).includes("Nothing stood out")).toBe(true);
  });
  it("describes one app, watch state and health", () => {
    expect(describeApp(app("X", 30, ["Can use the camera"], "com.android.vending")).includes("installed by com.android.vending")).toBe(true);
    expect(describeWatch({ accessibility: [{ pkg: "a", name: "Helper" }], admins: [], listeners: [] }).includes("Accessibility services on: Helper")).toBe(true);
    const h = describeHealth({ memTotalMb: 3800, memAvailMb: 900, memLow: true, batteryPercent: 42, charging: false, batteryTempC: 31.5, batteryHealth: "good", thermal: "moderate", storageFreeMb: 8000, storageTotalMb: 64000, uptimeHours: 50 });
    expect(h.includes("low: Android is closing apps")).toBe(true);
    expect(h.includes("running hot")).toBe(true);
    expect(h.includes("Battery: 42%")).toBe(true);
  });
  it("ranks screen time and storage, and summarises history", () => {
    expect(describeHeavy([{ name: "A", minutes: 135 }], 1).includes("2 h 15 min")).toBe(true);
    expect(describeStorageApps([{ name: "Big", totalMb: 2048, cacheMb: 512 }], 800).includes("Big: 2 GB")).toBe(true);
    const rows = [
      { ts: 0, battery: 80, charging: false, tempC: 30, memAvailMb: 1200, storageFreeMb: 9000, thermal: 0 },
      { ts: 2 * 86400000, battery: 60, charging: false, tempC: 36, memAvailMb: 800, storageFreeMb: 8000, thermal: 2 },
    ];
    const t = describeHistory(rows);
    expect(t.includes("Over the last 2 days")).toBe(true);
    expect(t.includes("highest 36.0")).toBe(true);
    expect(t.includes("ran hot in 1 of 2")).toBe(true);
    expect(describeHistory([]).includes("Not enough history")).toBe(true);
  });
});

describe("guardian commands and gating", () => {
  it("parses guardian commands", () => {
    expect(parsePhone("scan my apps")?.kind).toBe("guardian_scan_apps");
    expect(JSON.stringify(parsePhone("is TikTok safe?"))).toBe('{"kind":"guardian_check_app","app":"tiktok"}');
    expect(parsePhone("phone health")?.kind).toBe("guardian_phone_health");
    expect(parsePhone("which apps use the most storage")?.kind).toBe("guardian_storage_apps");
    expect(parsePhone("which apps drain my battery")?.kind).toBe("guardian_heavy_apps");
    expect(parsePhone("who has accessibility access")?.kind).toBe("guardian_watch_status");
    expect(JSON.stringify(parsePhone("start the guardian"))).toBe('{"kind":"guardian_setup","action":"start"}');
    expect(parsePhone("is it safe")).toBe(null);
  });
  it("is off by default; only changing tools ask", () => {
    expect(allowedToolsFor(["web"]).includes("guardian_scan_apps")).toBe(false);
    expect(allowedToolsFor(["guardian"]).includes("guardian_setup")).toBe(true);
    expect(getTool("guardian_scan_apps")?.confirm).toBe("none");
    expect(getTool("guardian_setup")?.confirm).toBe("ask");
    expect(getTool("guardian_open_app_settings")?.confirm).toBe("ask");
  });
});
