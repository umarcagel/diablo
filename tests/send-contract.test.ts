import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { isFullPath, parseSelfCheck, toFullPath } from "../shared/link";

const root = new URL("../", import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), "utf8");
const KT = "modules/diablo-link/android/src/main/java/expo/modules/diablolink/";
const kt = (f: string) => read(KT + f);

/** Sending broke once because a short Files location ("Download/a.apk") reached code that needed the full one. These keep every route honest. */
describe("a file location is always usable before it is sent", () => {
  const resolve = (p: string) => `/storage/emulated/0/${p}`;
  it("keeps full locations as they are", () => {
    for (const p of ["/storage/emulated/0/a.jpg", "content://media/external/1", "file:///x/y.pdf"]) expect(toFullPath(p, resolve)).toBe(p);
  });
  it("turns Files locations into full ones, whatever the name looks like", () => {
    expect(toFullPath("Download/photo (1).jpg", resolve)).toBe("/storage/emulated/0/Download/photo (1).jpg");
    expect(toFullPath("WhatsApp/Media/IMG-20261212-WA0004.jpg", resolve)).toBe("/storage/emulated/0/WhatsApp/Media/IMG-20261212-WA0004.jpg");
    expect(toFullPath("  Pictures/é ü 日本語.png ", resolve)).toBe("/storage/emulated/0/Pictures/é ü 日本語.png");
  });
  it("never returns a short location as if it were fine", () => {
    expect(isFullPath(toFullPath("Download/a.apk", () => ""))).toBe(false);
    expect(isFullPath(toFullPath("Download/a.apk", () => "still/short"))).toBe(false);
  });
  it("sendFile and expandForSend both go through toFullPath", () => {
    const src = read("lib/link.ts");
    expect(src).toMatch(/toFullPath\(f\.uri, absolutePath\)/);
    expect(src).toMatch(/const fullPath = .*toFullPath\(p, absolutePath\)/);
    expect((src.match(/fullPath\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
  });
  it("the AI tool only accepts full paths", () => {
    expect(read("lib/device-tools-link.ts")).toMatch(/startsWith\("\/"\)/);
  });
  it("only the known screens call sendFile", () => {
    const allowed = new Set(["lib/link.ts", "lib/device-tools-link.ts", "components/link-panel.tsx", "components/quick-send.tsx", "lib/memory-box.ts"]);
    const hits: string[] = [];
    for (const dir of ["lib", "components", "app/(tabs)"]) {
      for (const f of readdirSync(new URL(dir + "/", root)).filter((x) => /\.tsx?$/.test(x))) {
        if (/\bsendFile\(/.test(read(`${dir}/${f}`))) hits.push(`${dir}/${f}`);
      }
    }
    expect(hits.filter((h) => !allowed.has(h))).toEqual([]);
  });
});

describe("the sending code on the phone keeps its safety nets", () => {
  it("every place that opens a file to send resolves the location first", () => {
    expect(kt("LinkClient.kt")).toMatch(/LinkPaths\.resolve\(uri\)/);
    expect(kt("LinkQueue.kt")).toMatch(/fun resolvePath\(p: String\): String = LinkPaths\.resolve\(p\)/);
    expect(kt("LinkQueue.kt")).toMatch(/val uri = resolvePath\(e\.optString\("uri"\)\)/);
    expect(kt("LinkServer.kt")).toMatch(/File\(LinkPaths\.resolve\(e\.optString\("uri"\)\)\)/);
  });
  it("a missing file is refused when it is queued and checked again before it is sent", () => {
    const q = kt("LinkQueue.kt");
    expect(q).toMatch(/LinkPaths\.problem\(path\)/);
    expect(q).toMatch(/LinkPaths\.problem\(uri\)/);
  });
  it("saved lists are written safely, never straight over the old file", () => {
    for (const f of ["LinkQueue.kt", "LinkConfig.kt", "PcOutbox.kt"]) {
      expect(kt(f)).toMatch(/SafeFile\.write/);
      expect(kt(f)).not.toMatch(/(file\(ctx\)|file\?)\.writeText\(/);
    }
    const sf = kt("SafeFile.kt");
    expect(sf).toMatch(/renameTo/);
    expect(sf).toMatch(/\.bak/);
  });
  it("the receiving side never hangs up without a reason and never saves under a half-file name", () => {
    const s = kt("LinkServer.kt");
    expect(s).toMatch(/fun refuse\(/);
    expect(s).toMatch(/SKEW_MS/);
    expect(s).toMatch(/getExternalFilesDir/);
    expect(s).toMatch(/endsWith\("\.part", true\)/);
  });
  it("failed items are retried by themselves and each phone has its own sender", () => {
    const q = kt("LinkQueue.kt");
    expect(q).toMatch(/FAIL_WAITS/);
    expect(q).toMatch(/busyPeers/);
    expect(q).toMatch(/fun tidy\(/);
    expect(q).toMatch(/fun selfCheck\(/);
  });
  it("packing files into a zip refuses to leave a file out silently", () => {
    expect(kt("DiabloLinkModule.kt")).toMatch(/missing\.isNotEmpty\(\)/);
  });
});

describe("self-check results", () => {
  it("reads a good list and ignores rubbish", () => {
    expect(parseSelfCheck('[{"t":"A","ok":true,"note":""},{"t":"B","ok":false,"note":"no"}]')).toEqual([{ t: "A", ok: true, note: "" }, { t: "B", ok: false, note: "no" }]);
    expect(parseSelfCheck("nope")).toEqual([]);
    expect(parseSelfCheck('[{"ok":true}]')).toEqual([]);
  });
});
