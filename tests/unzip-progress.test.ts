import { percent, progressLine, type JobStatus } from "../shared/file-jobs";

let bad = 0;
const check = (name: string, ok: boolean) => { if (!ok) bad++; console.log(`${ok ? "✓" : "✗"} ${name}`); };

const s: JobStatus = { state: "running", kind: "unzip", total: 200 * 1048576, done: 50 * 1048576, files: 12, current: "photo.jpg" };
check("unzip shows its own verb, percent and file", progressLine(s) === "Unzipping · 25% · 50 MB of 200 MB · photo.jpg");
check("an archive of unknown size has no percent", progressLine({ ...s, total: 0 }) === "Unzipping · photo.jpg" && percent({ total: 0, done: 5 }) === 0);
if (bad) process.exit(1);
