// Nothing the person owns is deleted by itself. This guards the places that used to do it.
import { readFileSync } from "fs";
let bad = 0;
const ok = (c: boolean, m: string) => { if (!c) { bad++; console.log("✗", m); } };
const read = (f: string) => readFileSync(f, "utf8");
const body = (src: string, name: string) => { const i = src.indexOf(name); return i < 0 ? "" : src.slice(i, i + 400); };

ok(!/call\(/.test(body(read("lib/phone-control.ts"), "export function purgeOldRecycle")), "recycle folder is not emptied by itself");
ok(!/deleteRecycled|purged = true/.test(body(read("lib/free-phone.ts"), "export async function purgeExpired")), "free-phone items are not purged by themselves");
ok(!/purgeBin\(/.test(body(read("lib/storage/store.ts"), "export async function purgeOldBin")), "deleted notes are not erased by themselves");
ok(/return facts;/.test(body(read("shared/brain/knowledge.ts"), "export function prune")), "learned facts are not pruned");
const meter = read("modules/diablo-link/android/src/main/java/expo/modules/diablolink/Meter.kt");
ok(!/KEEP_DAYS/.test(meter) && !/e\.remove\(/.test(meter), "meter never forgets a day");
ok(/meter-days\.json/.test(meter) && /fun restore\(/.test(meter), "meter keeps a file copy and can restore");
ok(/ACTION_SHUTDOWN/.test(read("modules/diablo-link/android/src/main/java/expo/modules/diablolink/MeterService.kt")), "meter saves on shutdown");
ok(/MAX_RECEIVED = 1_000_000/.test(read("shared/link.ts")), "received list is never cut");
ok(read("shared/memory-box.ts").includes("diablo.meter.history.v1"), "data history is in the locked backup");
const q = read("modules/diablo-link/android/src/main/java/expo/modules/diablolink/LinkQueue.kt");
ok(/KEEP_MS = Long\.MAX_VALUE/.test(q), "waiting items are not dropped by age");
process.exit(bad ? 1 : 0);
