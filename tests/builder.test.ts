import { readFileSync } from "node:fs";
import {
  APP_CHECK_YML, SELF_CHECK_YML, addWhatsNew, branchAllowed, branchNameFor, bumpAppConfig, bumpPackageJson, fitContext, needsClaude,
  parseFiles, parsePicked, pathProblem, repoAllowed, repoNameFor, slugOf,
} from "../shared/builder";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

// Which repositories Diablo may write to
ok(repoAllowed("umarcagel/diablo"), "Diablo's own repo is allowed");
ok(repoAllowed("umarcagel/diablo-app-tips"), "an app repo it made is allowed");
ok(!repoAllowed("umarcagel/diablo-personal"), "the private repo is never allowed");
ok(!repoAllowed("umarcagel/other"), "other repos are not allowed");
ok(!repoAllowed("someone/diablo-app-x"), "another owner's app repo is not allowed");
ok(!repoAllowed("umarcagel/diablo-app-personal-notes"), "anything named personal is not allowed");
ok(repoNameFor("My Tip Calc!") === "diablo-app-my-tip-calc", "repo names are tidy");
ok(repoNameFor("Tips", ["diablo-app-tips"]) === "diablo-app-tips-2", "a taken name gets a number (nothing overwritten)");
ok(slugOf("  !!! ") === "app", "an empty name still gives a slug");
ok(branchAllowed(branchNameFor("Faster notes", new Date("2026-12-25T10:30:00Z"))), "branch names are diablo/…");
ok(!branchAllowed("main") && !branchAllowed("diablo/../main") && !branchAllowed("feature/x"), "main and other branches are not allowed");

// Paths
for (const p of [".github/workflows/x.yml", "../x", "/etc/passwd", "a\\b", ".env", "keys/a.pem", "node_modules/x/index.js", ".git/config"]) ok(pathProblem(p, "app") !== null, `app path refused: ${p}`);
ok(pathProblem("index.html", "app") === null && pathProblem("css/site.css", "app") === null, "normal app files are fine");
for (const p of ["modules/diablo-alarm/android/build.gradle", "package.json", "app.config.ts", "pnpm-lock.yaml", ".github/workflows/build-apk.yml", "lib/builder.ts", "shared/github.ts", "components/builder-panel.tsx", "lib/creator.ts", "shared/secrets.ts", "tests/permanence.test.ts", "lib/lesson-share.ts", "desktop/package.json", "desktop/src/main.js"])
  ok(pathProblem(p, "self") !== null, `Diablo path refused: ${p}`);
for (const p of ["lib/notes.ts", "shared/calc.ts", "components/info-panel.tsx", "tests/calc.test.ts", "app/(tabs)/index.tsx", "desktop/src/features.json"])
  ok(pathProblem(p, "self") === null, `Diablo path allowed: ${p}`);

// The AI's reply
const reply = "I made it.\n=== FILE: index.html ===\n```html\n<h1>Hi</h1>\n```\n=== END FILE ===\n=== FILE: .github/workflows/x.yml ===\nbad\n=== END FILE ===\n=== FILE: app.js ===\nlet a = 1;\n=== END FILE ===";
const r = parseFiles(reply, "app");
ok(r.files.length === 2 && r.files[0].path === "index.html" && r.files[0].content === "<h1>Hi</h1>\n", "files are read and code fences removed");
ok(r.rejected.length === 1 && /workflow/.test(r.rejected[0].why), "a workflow file written by the AI is refused");
ok(r.notes === "I made it.", "the one-line note is kept");
const dup = parseFiles("=== FILE: a.js ===\n1\n=== END FILE ===\n=== FILE: a.js ===\n2\n=== END FILE ===", "app");
ok(dup.files.length === 1 && dup.rejected.length === 1, "the same file twice is refused");
const unfinished = parseFiles("=== FILE: a.js ===\nlet x = 1;", "app");
ok(unfinished.files.length === 1, "a reply cut off at the end still keeps the last file");
ok(parseFiles("just words", "app").files.length === 0, "words without files give no files");
const big = parseFiles(`=== FILE: big.js ===\n${"x".repeat(250_000)}\n=== END FILE ===`, "app");
ok(big.files.length === 0 && big.rejected.length === 1, "a huge file is refused");
const self = parseFiles("=== FILE: package.json ===\n{}\n=== END FILE ===\n=== FILE: lib/a.ts ===\nexport {}\n=== END FILE ===", "self");
ok(self.files.length === 1 && self.rejected[0].path === "package.json", "package.json cannot be changed by the AI");

// Picking files
const existing = ["lib/a.ts", "lib/b.ts", "package.json", "modules/x/y.kt"];
const picked = parsePicked("1. lib/a.ts\n- `lib/b.ts`\npackage.json\nmodules/x/y.kt\nlib/new.ts\nnonsense", existing);
ok(JSON.stringify(picked) === JSON.stringify(["lib/a.ts", "lib/b.ts", "lib/new.ts"]), "only allowed files are picked (new files in allowed areas are fine)");

// Fitting the prompt
const files = [{ path: "a", content: "x".repeat(100_000) }, { path: "b", content: "y".repeat(50_000) }, { path: "c", content: "z".repeat(10) }];
const fit = fitContext(files);
ok(fit.map((f) => f.path).join() === "b,c", "too-big context is trimmed, the small files stay in order");

// What needs Claude
ok(needsClaude("add a Kotlin service") && needsClaude("needs a new android permission") && needsClaude("install a library"), "native and package requests go to Claude");
ok(!needsClaude("make the note list show the date") && !needsClaude("a tip calculator"), "ordinary requests do not");

// Version bump written by Diablo
const cfg = 'export default { version: "3.66.0", android: { versionCode: 4470 } }';
const b = bumpAppConfig(cfg);
ok(!!b && b.version === "3.66.1" && b.code === 4471 && /versionCode: 4471/.test(b.text), "version and versionCode both go up");
ok(bumpAppConfig("nothing") === null, "no bump when the file looks different");
ok(bumpPackageJson('{\n  "version": "3.66.0",\n  "x": "1.2.3"\n}', "3.66.1").includes('"version": "3.66.1"'), "package.json version bumped");
const wn = addWhatsNew("x\nexport const RELEASES: readonly Release[] = [\n  { version: \"1\" },\n];", "3.66.1", 'Faster "notes"');
ok(/Diablo Builder: Faster \\"notes\\"/.test(wn) && wn.indexOf("3.66.1") < wn.indexOf('"1"'), "the release note is added on top and quoted safely");

// The checks GitHub runs
ok(!/pull_request|workflow_dispatch/.test(SELF_CHECK_YML) && /diablo\/\*\*/.test(SELF_CHECK_YML), "the Diablo check only runs on diablo/** branches");
ok(/Diablo version bump/.test(SELF_CHECK_YML) && /only Claude may change/.test(SELF_CHECK_YML), "the check rejects forbidden files, except Diablo's own version bump");
ok(/CHECK FAILED/.test(SELF_CHECK_YML) && /CHECK FAILED/.test(APP_CHECK_YML), "both checks leave a failure comment");
ok(/GH_TOKEN: \$\{\{ github.token \}\}/.test(APP_CHECK_YML) && !/secrets\./.test(APP_CHECK_YML + SELF_CHECK_YML), "no secrets are used by the checks");
const onDisk = readFileSync(".github/workflows/check.yml", "utf8");
ok(onDisk === SELF_CHECK_YML, ".github/workflows/check.yml is exactly the text in shared/builder.ts");

// Permanence: the builder never deletes anything
const code = readFileSync("lib/builder.ts", "utf8") + readFileSync("shared/builder-engine.ts", "utf8") + readFileSync("shared/github.ts", "utf8");
ok(!/"DELETE"|\.delete\(|deleteRepo|force:\s*true/.test(code), "the builder has no delete or force-push calls");
ok(!/\bmain\b.*putFile|putFile\([^)]*DIABLO_REPO[^)]*"main"/.test((readFileSync("lib/builder.ts", "utf8") + readFileSync("shared/builder-engine.ts", "utf8")).split("\n").filter((l) => /DIABLO_REPO/.test(l) && /putFile/.test(l) && /"main"/.test(l)).join("\n")), "no direct write to Diablo's main");
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
