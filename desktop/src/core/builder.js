"use strict";
/**
 * Diablo Builder: the pure rules (no network, no phone code), so they can be tested.
 * Diablo writes code with the AI models it already has, keeps it in GitHub and has GitHub check it.
 * The rules here decide what the AI may touch. They are checked in code, never left to the AI.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.NEEDS_CLAUDE_HINT = exports.stateLine = exports.SELF_CHECK_YML = exports.APP_CHECK_YML = exports.pickPrompt = exports.branchAllowed = exports.branchNameFor = exports.repoNameFor = exports.MAX_CONTEXT_BYTES = exports.MAX_CONTEXT_FILES = exports.MAX_FIX_TRIES = exports.MAX_TOTAL_BYTES = exports.MAX_FILE_BYTES = exports.MAX_FILES_PER_TURN = exports.DEFAULT_BUILD_MODEL = exports.BRANCH_PREFIX = exports.APP_PREFIX = exports.DIABLO_REPO = exports.OWNER = void 0;
exports.repoAllowed = repoAllowed;
exports.slugOf = slugOf;
exports.pathProblem = pathProblem;
exports.parseFiles = parseFiles;
exports.newAppPrompt = newAppPrompt;
exports.parsePicked = parsePicked;
exports.changePrompt = changePrompt;
exports.fixAppPrompt = fixAppPrompt;
exports.changeAppPrompt = changeAppPrompt;
exports.fitContext = fitContext;
exports.bumpAppConfig = bumpAppConfig;
exports.bumpPackageJson = bumpPackageJson;
exports.addWhatsNew = addWhatsNew;
exports.needsClaude = needsClaude;
exports.OWNER = "umarcagel";
exports.DIABLO_REPO = "umarcagel/diablo";
exports.APP_PREFIX = "diablo-app-";
exports.BRANCH_PREFIX = "diablo/";
/** The default model for building. It can be changed on the Builder screen. */
exports.DEFAULT_BUILD_MODEL = "deepseek/deepseek-chat";
exports.MAX_FILES_PER_TURN = 40;
exports.MAX_FILE_BYTES = 200000;
exports.MAX_TOTAL_BYTES = 600000;
exports.MAX_FIX_TRIES = 3;
/** Files the AI may be shown when it changes Diablo itself. */
exports.MAX_CONTEXT_FILES = 8;
exports.MAX_CONTEXT_BYTES = 120000;
/** Repositories Diablo may write to: the ones it made itself, and Diablo's own. Never the private one. */
function repoAllowed(full) {
    const m = /^([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)$/.exec(full.trim());
    if (!m)
        return false;
    const name = m[2].toLowerCase();
    if (name.includes("personal"))
        return false;
    if (full === exports.DIABLO_REPO)
        return true;
    return m[1].toLowerCase() === exports.OWNER && name.startsWith(exports.APP_PREFIX);
}
function slugOf(text) {
    const s = text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 30).replace(/-+$/, "");
    return s || "app";
}
const repoNameFor = (title, taken = []) => {
    const base = exports.APP_PREFIX + slugOf(title);
    let n = base;
    let i = 2;
    while (taken.some((t) => t.toLowerCase() === n))
        n = `${base}-${i++}`;
    return n;
};
exports.repoNameFor = repoNameFor;
const branchNameFor = (title, now = new Date()) => `${exports.BRANCH_PREFIX}${slugOf(title)}-${now.toISOString().slice(5, 16).replace(/[-:T]/g, "")}`;
exports.branchNameFor = branchNameFor;
const branchAllowed = (b) => /^diablo\/[a-z0-9][a-z0-9-]{0,60}$/.test(b);
exports.branchAllowed = branchAllowed;
/** Paths nobody (not the AI) may write in any project. */
function commonBad(p) {
    if (!p || p.length > 150)
        return "the path is empty or too long";
    if (p.startsWith("/") || p.includes("\\") || /(^|\/)\.\.?(\/|$)/.test(p))
        return "the path is not a plain relative path";
    if (/(^|\/)\.git(\/|$)/.test(p))
        return "it is inside .git";
    if (/(^|\/)\.github(\/|$)/.test(p))
        return "GitHub workflow files are written only by Diablo itself";
    if (/(^|\/)node_modules(\/|$)/.test(p))
        return "it is inside node_modules";
    if (/(^|\/)\.env/.test(p) || /\.(pem|key|keystore|jks|p12)$/i.test(p))
        return "it could hold a secret";
    return null;
}
/** Where the AI may change Diablo itself. Native code (Kotlin, manifests, build files) is never here: it goes to Claude. */
const SELF_OK = [/^app\//, /^components\//, /^lib\//, /^shared\//, /^tests\//, /^constants\//, /^hooks\//, /^desktop\/(src|test)\//];
/** Inside those areas, files the AI still may not change: the builder itself, secrets, the creator ritual, the safety guards. */
const SELF_PROTECTED = [
    /^lib\/builder/, /^shared\/builder/, /^shared\/github/, /^components\/builder/, /^tests\/builder/, /^tests\/github/,
    /^lib\/creator/, /^shared\/creator/, /^shared\/secrets/, /^lib\/lesson-share/, /^shared\/lesson-share/,
    /^lib\/activity-guard/, /^shared\/prime-directive/, /^tests\/permanence/, /^lib\/app-lock/, /^shared\/app-lock/,
    /^lib\/refusal-guard/, /^shared\/refusal/, /^shared\/score/, /^lib\/score/, /^tests\/score/, /^shared\/browser-guard/, /^desktop\/src\/(main|link|updater)/,
];
/** Why this path is not allowed, or null when it is fine. */
function pathProblem(path, kind) {
    const bad = commonBad(path);
    if (bad)
        return bad;
    if (kind === "self") {
        if (!SELF_OK.some((r) => r.test(path)))
            return "that part of Diablo (native code, build files, package files) is changed only by Claude";
        if (SELF_PROTECTED.some((r) => r.test(path)))
            return "that file protects Diablo's safety and is changed only by Claude";
    }
    return null;
}
const START = /^=== FILE: (.+?) ===\s*$/;
const END = /^=== END FILE ===\s*$/;
/** Reads the AI's reply: files in a fixed format, and any plain text before them (kept as notes). */
function parseFiles(reply, kind) {
    const lines = reply.replace(/\r\n/g, "\n").split("\n");
    const files = [];
    const rejected = [];
    const notes = [];
    let cur = null;
    let total = 0;
    const finish = () => {
        if (!cur)
            return;
        let body = cur.body;
        if (body.length && /^```/.test(body[0].trim()))
            body = body.slice(1);
        if (body.length && /^```\s*$/.test(body[body.length - 1].trim()))
            body = body.slice(0, -1);
        const content = body.join("\n").replace(/\s+$/, "") + "\n";
        const path = cur.path.trim().replace(/^`|`$/g, "");
        const why = pathProblem(path, kind);
        const bytes = new TextEncoder().encode(content).length;
        if (why)
            rejected.push({ path, why });
        else if (files.some((f) => f.path === path))
            rejected.push({ path, why: "it appeared twice" });
        else if (bytes > exports.MAX_FILE_BYTES)
            rejected.push({ path, why: "the file is too big" });
        else if (files.length >= exports.MAX_FILES_PER_TURN)
            rejected.push({ path, why: "too many files in one go" });
        else if (total + bytes > exports.MAX_TOTAL_BYTES)
            rejected.push({ path, why: "too much code in one go" });
        else {
            files.push({ path, content });
            total += bytes;
        }
        cur = null;
    };
    for (const line of lines) {
        const s = START.exec(line);
        if (s) {
            finish();
            cur = { path: s[1], body: [] };
            continue;
        }
        if (cur && END.test(line)) {
            finish();
            continue;
        }
        if (cur)
            cur.body.push(line);
        else if (line.trim())
            notes.push(line.trim());
    }
    finish();
    return { files, rejected, notes: notes.join(" ").slice(0, 400) };
}
const FORMAT = [
    "Reply ONLY with files, each written exactly like this (the whole file, never a part of it):",
    "=== FILE: path/to/file ===",
    "(the full file)",
    "=== END FILE ===",
    "You may put one short sentence before the first file saying what you did.",
].join("\n");
function newAppPrompt(request, rules = "") {
    return [
        "You are Diablo's builder. Write a small web app that works by opening index.html in a phone browser.",
        "Rules: plain HTML, CSS and JavaScript only; no build step; no libraries or fonts loaded from the internet; nothing is sent anywhere; data stays on the device (localStorage is fine); big touch-friendly buttons; clean and simple look; every file small.",
        "Always include index.html and a README.md that says in two sentences what the app does. Do not write any file under .github.",
        ...(rules ? ["", rules, ""] : []),
        FORMAT,
        "",
        "The app to build:",
        request.trim().slice(0, 2000),
    ].join("\n");
}
const pickPrompt = (request, paths) => [
    "You change Diablo, a React Native (Expo) app written in TypeScript. Decide which files must be changed or created for this request.",
    `Reply with at most ${exports.MAX_CONTEXT_FILES} file paths, one per line, and nothing else. Only use paths from these areas: app/, components/, lib/, shared/, tests/, constants/, desktop/src/, desktop/test/. Prefer a few small changes. Never pick native code or build files.`,
    "",
    "Request:",
    request.trim().slice(0, 2000),
    "",
    "Existing files:",
    paths.join("\n"),
].join("\n");
exports.pickPrompt = pickPrompt;
/** Reads the list of paths the AI picked, keeping only real, allowed ones. */
function parsePicked(reply, existing, kind = "self") {
    const set = new Set(existing);
    const out = [];
    for (const raw of reply.split("\n")) {
        const p = raw.replace(/^[\s\-*\d.)]+/, "").replace(/`/g, "").trim();
        if (!p || out.includes(p))
            continue;
        if (pathProblem(p, kind))
            continue;
        // A new file is allowed (a new test, a new helper), but only when it sits in an allowed area.
        if (!set.has(p) && !/\.(ts|tsx|json|md|js)$/.test(p))
            continue;
        out.push(p);
        if (out.length >= exports.MAX_CONTEXT_FILES)
            break;
    }
    return out;
}
function changePrompt(request, current, failure, rules = "") {
    const parts = [
        "You change Diablo, a React Native (Expo) app written in TypeScript (shared/ holds plain logic with tests in tests/, lib/ holds phone code, components/ holds screens).",
        "Make the smallest change that does the request. Keep every existing behaviour. Never delete data or add automatic deleting: anything that deletes must ask the user first. Do not add packages. Do not touch native code. Add or update a test in tests/ when you add logic to shared/ (tests print a check mark or a cross line per check and count failures, like the existing ones).",
        ...(rules ? ["", rules, ""] : []),
        FORMAT,
        "",
        "Request:",
        request.trim().slice(0, 2000),
    ];
    if (failure)
        parts.push("", "Your last attempt FAILED the automatic check with this message. Fix it:", failure.slice(0, 3000));
    parts.push("", "Current files:");
    for (const f of current)
        parts.push(`=== CURRENT: ${f.path} ===`, f.content, "=== END CURRENT ===");
    return parts.join("\n");
}
function fixAppPrompt(request, current, failure, rules = "") {
    const parts = [
        "You are Diablo's builder fixing a small web app (plain HTML, CSS, JavaScript; opens from index.html; nothing from the internet).",
        "Its automatic check failed. Fix the problem with the smallest change. Do not write any file under .github.",
        ...(rules ? ["", rules, ""] : []),
        FORMAT,
        "",
        "What the app should do:",
        request.trim().slice(0, 2000),
        "",
        "The failed check said:",
        failure.slice(0, 3000),
        "",
        "Current files:",
    ];
    for (const f of current)
        parts.push(`=== CURRENT: ${f.path} ===`, f.content, "=== END CURRENT ===");
    return parts.join("\n");
}
function changeAppPrompt(request, current, rules = "") {
    const parts = [
        "You are Diablo's builder changing a small web app (plain HTML, CSS, JavaScript; opens from index.html; nothing from the internet). Make the change asked for, keep what works. Do not write any file under .github.",
        ...(rules ? ["", rules, ""] : []),
        FORMAT,
        "",
        "The change to make:",
        request.trim().slice(0, 2000),
        "",
        "Current files:",
    ];
    for (const f of current)
        parts.push(`=== CURRENT: ${f.path} ===`, f.content, "=== END CURRENT ===");
    return parts.join("\n");
}
/** Keeps the files that fit in the prompt (the smallest first so more of them fit). */
function fitContext(files) {
    const sorted = [...files].sort((a, b) => a.content.length - b.content.length);
    const out = [];
    let used = 0;
    for (const f of sorted) {
        if (used + f.content.length > exports.MAX_CONTEXT_BYTES)
            continue;
        out.push(f);
        used += f.content.length;
    }
    return files.filter((f) => out.includes(f));
}
/* ---------- GitHub check workflows (written by Diablo, never by the AI) ---------- */
const REPORT_FAILURE = `          if [ $code -ne 0 ]; then
            printf 'CHECK FAILED\\n%s' "$(tail -n 60 check.log | head -c 3000)" > body.txt
            gh api repos/\${{ github.repository }}/commits/\${{ github.sha }}/comments -F body=@body.txt > /dev/null || true
          fi
          exit $code
        env:
          GH_TOKEN: \${{ github.token }}
`;
exports.APP_CHECK_YML = `name: Check

# Written by Diablo. Checks the app after every change and leaves a comment on the commit when something is wrong.
on:
  push:
    branches: ["**"]
permissions:
  contents: write
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 10
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - name: Check the app
        run: |
          set +e
          (
            test -f index.html || { echo "index.html is missing"; exit 1; }
            for f in $(find . -name "*.js" -not -path "./node_modules/*" -not -path "./.git/*"); do node --check "$f" || exit 1; done
            grep -rEl "https?://[^\\"' ]+\\.(js|css)" --include=*.html . && { echo "A page loads code from the internet. Keep everything inside the app."; exit 1; }
            grep -rEli "maxlength" --include=*.html --include=*.js . && { echo "Do not limit how much the user can type (no maxlength). Their own text must never be cut."; exit 1; }
            grep -rEl "localStorage\\.(clear|removeItem)" --include=*.js --include=*.html . | while read f; do grep -q "confirm(" "$f" || { echo "$f deletes saved data without asking first. Call confirm() before any delete."; exit 1; }; done || exit 1
            echo "All good"
          ) > check.log 2>&1
          code=$?
          cat check.log
${REPORT_FAILURE}`;
exports.SELF_CHECK_YML = `name: Diablo change check

# Written by Diablo's builder rules. Quick check (a few minutes) for changes Diablo made on a diablo/* branch.
# It runs Diablo's tests and a syntax check of the changed files. It does not build the app.
on:
  push:
    branches: ["diablo/**"]
permissions:
  contents: write
jobs:
  check:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: pnpm/action-setup@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: pnpm
      - name: Install dependencies
        run: pnpm install --frozen-lockfile || pnpm install --no-frozen-lockfile
      - name: Check the change
        run: |
          set +e
          (
            git fetch origin main --depth=1000 > /dev/null 2>&1
            changed=$(git diff --name-only origin/main...HEAD | grep -E '\\.(ts|tsx|js)$' | grep -E '^(app|components|lib|shared|tests|constants|hooks|desktop/src)/')
            echo "Changed files: $changed"
            base=HEAD
            if [ "$(git log -1 --format=%s)" = "Diablo version bump" ]; then
              extra=$(git diff --name-only HEAD~1 HEAD | grep -vE '^(app.config.ts|package.json|shared/whats-new.ts)$')
              if [ -n "$extra" ]; then echo "The version bump touched other files: $extra"; exit 1; fi
              base=HEAD~1
            fi
            bad=$(git diff --name-only origin/main...$base | grep -E '^(\\.github/|modules/|package.json|pnpm-lock.yaml|app.config.ts|lib/builder|shared/builder|shared/github|components/builder|shared/score|lib/score|tests/score)')
            if [ -n "$bad" ]; then echo "This change touches files that only Claude may change: $bad"; exit 1; fi
            for f in $changed; do [ -f "$f" ] && { pnpm exec esbuild "$f" --log-level=error --outfile=/tmp/out.js || { echo "Syntax error in $f"; exit 1; }; }; done
            fail=0
            for t in tests/*.test.ts; do
              out=$(timeout 120 pnpm exec tsx "$t" 2>&1); c=$?
              if [ $c -ne 0 ] || echo "$out" | grep -q "✗"; then echo "TEST FAILED: $t"; echo "$out" | grep "✗" -A4 | head -30; echo "$out" | tail -8; fail=1; fi
            done
            [ $fail -eq 0 ] || exit 1
            echo "All good"
          ) > check.log 2>&1
          code=$?
          cat check.log
${REPORT_FAILURE}`;
/* ---------- version bump written by Diablo (not the AI) when a self change is merged ---------- */
function bumpAppConfig(src) {
    const v = /version: "(\d+)\.(\d+)\.(\d+)"/.exec(src);
    const c = /versionCode: (\d+)/.exec(src);
    if (!v || !c)
        return null;
    const version = `${v[1]}.${v[2]}.${Number(v[3]) + 1}`;
    const code = Number(c[1]) + 1;
    return { text: src.replace(v[0], `version: "${version}"`).replace(c[0], `versionCode: ${code}`), version, code };
}
function bumpPackageJson(src, version) {
    return src.replace(/"version": "\d+\.\d+\.\d+"/, `"version": "${version}"`);
}
function addWhatsNew(src, version, title) {
    const key = "export const RELEASES: readonly Release[] = [\n";
    const safe = (t) => JSON.stringify(t.replace(/\s+/g, " ").trim().slice(0, 120));
    const entry = `  { version: ${JSON.stringify(version)}, title: ${safe("Diablo Builder: " + title)}, items: [${safe("Diablo wrote this change itself and it passed its automatic check. Not yet tested on a real phone.")}] },\n`;
    return src.includes(key) ? src.replace(key, key + entry) : src;
}
const stateLine = (p) => p.state === "passed" ? "Passed its check, not tried on a phone yet" :
    p.state === "failed" ? "Check failed" :
        p.state === "checking" ? "GitHub is checking it" :
            p.state === "merged" ? "In Diablo (a new app build follows)" :
                p.state === "stopped" ? "Stopped" : "Writing…";
exports.stateLine = stateLine;
/** Shown when the change needs something only Claude can do. */
exports.NEEDS_CLAUDE_HINT = "That needs native code, a new package or a build setting. Diablo's builder does not change those. It is saved in the list for Claude.";
/** Whether a request is about things the builder cannot do alone (native code, packages, permissions). */
function needsClaude(request) {
    return /\b(kotlin|java|gradle|manifest|native (code|module)|android permission|permission|install(ing)? (a )?(package|library)|npm|pnpm|new library|new package|accessibility service|foreground service|broadcast receiver)\b/i.test(request);
}
