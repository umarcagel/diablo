"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BRANCH_NOTE = void 0;
exports.validToken = validToken;
exports.createBuilder = createBuilder;
/**
 * Diablo Builder's brain, shared by the phone and the PC app. It never touches storage, the network or the AI directly:
 * everything outside comes in through `Env`, so the same rules and the same code run on both and can be tested here.
 * (The PC runs a compiled copy: desktop/src/core/. Run `npm run pc-core` after changing this file; a test checks they match.)
 */
const builder_1 = require("./builder");
const builder_rules_1 = require("./builder-rules");
const github_1 = require("./github");
function validToken(raw) {
    const t = raw.trim();
    if (t.length < 20)
        return "That token looks too short.";
    if (/\s/.test(t))
        return "A token has no spaces. Paste only the token itself.";
    return null;
}
function createBuilder(env) {
    const log = (summary, ok = true) => env.log(summary, ok);
    async function load() {
        try {
            const raw = await env.loadRaw();
            const s = raw ? JSON.parse(raw) : {};
            return { model: s.model || builder_1.DEFAULT_BUILD_MODEL, projects: Array.isArray(s.projects) ? s.projects : [], needs: Array.isArray(s.needs) ? s.needs : [], login: s.login, lessons: s.lessons && typeof s.lessons === "object" ? s.lessons : {} };
        }
        catch {
            return { model: builder_1.DEFAULT_BUILD_MODEL, projects: [], needs: [] };
        }
    }
    async function update(fn) { const s = await load(); fn(s); await env.saveRaw(JSON.stringify(s)); return s; }
    async function putProject(p) {
        await update((s) => { const i = s.projects.findIndex((x) => x.id === p.id); if (i >= 0)
            s.projects[i] = p;
        else
            s.projects.unshift(p); });
    }
    const setModel = (model) => update((s) => { s.model = model.trim() || builder_1.DEFAULT_BUILD_MODEL; });
    const addNeed = (text) => update((s) => { s.needs.unshift({ at: new Date().toISOString(), text: text.slice(0, 1500) }); });
    const lessonKey = (p) => (p.kind === "self" ? "self" : p.repo);
    const addLessonFor = (key, text) => update((s) => { s.lessons = { ...(s.lessons ?? {}), [key]: (0, builder_rules_1.addLesson)(s.lessons?.[key], text) }; });
    /** The rule block for one project: Layer 1 always, Layer 2 (Diablo's own, or the app's RULES.md), and the lessons so far. */
    async function rulesFor(kind, repo, branch, about, title = "") {
        const st = await load();
        if (kind === "self")
            return (0, builder_rules_1.rulesBlock)(builder_rules_1.DIABLO_RULES, st.lessons?.self);
        let layer2 = about !== undefined ? (0, builder_rules_1.layer2FromAbout)(title, about) : "";
        const lessons = [...(st.lessons?.[repo] ?? [])];
        if (about === undefined) {
            try {
                const gh = await api();
                layer2 = (await gh.getFile(repo, "RULES.md", branch))?.content ?? "";
                const les = (await gh.getFile(repo, "LESSONS.md", branch))?.content ?? "";
                for (const l of les.split("\n")) {
                    const t = l.replace(/^[-*\s]+/, "").trim();
                    if (t && !t.startsWith("#") && !lessons.includes(t))
                        lessons.push(t);
                }
            }
            catch { /* the app has no rule file yet: Layer 1 still applies */ }
        }
        return (0, builder_rules_1.rulesBlock)(layer2, lessons);
    }
    /** Asks for the plan first, in plain words. Nothing is written anywhere. */
    async function makePlan(kind, title, request, onStatus, repo = "") {
        try {
            const st = await load();
            const rules = await rulesFor(kind === "self" ? "self" : "app", repo, "main", kind === "app" ? "" : undefined, title);
            onStatus("Thinking about the plan…");
            const plan = (0, builder_rules_1.cleanPlan)(await askCode((0, builder_rules_1.planPrompt)(request, rules, kind), st.model, onStatus));
            if (!plan)
                return { ok: false, error: "The AI did not give a plan. Try again." };
            return { ok: true, plan };
        }
        catch (e) {
            return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." };
        }
    }
    /* ---------- token ---------- */
    async function connect(raw) {
        const bad = validToken(raw);
        if (bad)
            return { ok: false, error: bad };
        try {
            const me = await (0, github_1.github)(raw.trim(), env.fetch).whoami();
            if (me.login.toLowerCase() !== "umarcagel")
                return { ok: false, error: `This token belongs to ${me.login}. Diablo's builder only works with the umarcagel account.` };
            await env.setToken(raw.trim());
            await update((s) => { s.login = me.login; });
            log("Builder connected to GitHub");
            return { ok: true, login: me.login };
        }
        catch (e) {
            return { ok: false, error: e instanceof Error ? e.message : "Could not reach GitHub." };
        }
    }
    async function disconnect() {
        await env.deleteToken().catch(() => undefined);
        log("Builder disconnected from GitHub (projects and repositories are kept)");
    }
    async function api() {
        const t = await env.getToken();
        if (!t)
            throw new Error("Connect GitHub first.");
        return (0, github_1.github)(t, env.fetch);
    }
    /* ---------- the AI ---------- */
    /** Asks one model for code. OpenRouter with the chosen model first; the others only if it fails. */
    async function askCode(prompt, model, onStatus) {
        const why = [];
        for (const p of await env.providers()) {
            const useModel = p.id === "openrouter" ? model : p.defaultModel;
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 280000);
            try {
                const r = await env.fetch(p.chatUrl, {
                    method: "POST",
                    headers: { Authorization: `Bearer ${p.apiKey}`, "Content-Type": "application/json", ...(p.id === "openrouter" ? { "HTTP-Referer": "https://diablo.local", "X-Title": "Diablo" } : {}) },
                    body: JSON.stringify({ model: useModel, messages: [{ role: "user", content: prompt }], max_tokens: p.id === "openrouter" ? 16000 : 8000, temperature: 0.2 }),
                    signal: ctl.signal,
                });
                const data = (await r.json().catch(() => null));
                if (!r.ok) {
                    const m = data?.error?.message ?? "";
                    why.push(`${p.name}: ${r.status === 429 ? "rate limit" : r.status === 402 ? "no credit left" : r.status === 401 ? "key rejected" : `error ${r.status}`}${m && r.status !== 429 ? ` (${m.slice(0, 80)})` : ""}`);
                    onStatus(`${p.name} said no, trying the next one…`);
                    continue;
                }
                const text = data?.choices?.[0]?.message?.content;
                if (text && text.trim())
                    return text;
                why.push(`${p.name}: empty answer`);
            }
            catch (e) {
                why.push(`${p.name}: ${e instanceof Error && e.name === "AbortError" ? "took too long" : "not reachable"}`);
            }
            finally {
                clearTimeout(timer);
            }
        }
        throw new Error(why.length ? `The AI could not do it. ${why.join("; ")}.` : "Add an OpenRouter key first (Menu > AI providers).");
    }
    const newProject = (kind, title, repo, branch, request) => ({
        id: Date.now().toString(36), kind, title: title.trim().slice(0, 60) || "Untitled", repo, branch, request,
        createdAt: new Date().toISOString(), state: "working", tries: 0,
    });
    async function readFiles(gh, repo, branch, paths) {
        const out = [];
        for (const p of paths) {
            const f = await gh.getFile(repo, p, branch).catch(() => null);
            if (f)
                out.push({ path: p, content: f.content });
        }
        return out;
    }
    async function pushAll(gh, repo, branch, files, message) {
        let sha = "";
        for (const f of files)
            sha = await gh.putFile(repo, f, branch, `${message}: ${f.path}`);
        return sha;
    }
    /* ---------- new app ---------- */
    async function buildNewApp(title, request, onStatus, about) {
        try {
            if ((0, builder_1.needsClaude)(request)) {
                await addNeed(`${title}: ${request}`);
                return { ok: false, needsClaude: true, error: "A web app cannot do that. It is saved in the list for Claude." };
            }
            const gh = await api();
            const st = await load();
            onStatus("Writing the app…");
            const rules = (0, builder_rules_1.rulesBlock)((0, builder_rules_1.layer2FromAbout)(title, about), []);
            let parsed = (0, builder_1.parseFiles)(await askCode((0, builder_1.newAppPrompt)(request, rules), st.model, onStatus), "app");
            if (!parsed.files.some((f) => f.path === "index.html")) {
                onStatus("Trying once more…");
                parsed = (0, builder_1.parseFiles)(await askCode((0, builder_1.newAppPrompt)(request, rules), st.model, onStatus), "app");
            }
            if (!parsed.files.some((f) => f.path === "index.html"))
                return { ok: false, error: "The AI did not write a usable app. Nothing was created. Try again or describe it differently." };
            onStatus("Making your private repository…");
            const taken = await gh.listAppRepos().catch(() => []);
            const name = (0, builder_1.repoNameFor)(title, taken.map((t) => t.split("/")[1]));
            const { full } = await gh.createRepo(name, `Made by Diablo: ${title}`.slice(0, 100));
            const p = newProject("app", title, full, "main", request);
            await putProject(p);
            onStatus("Saving the files to GitHub…");
            await pushAll(gh, full, "main", [...parsed.files.filter((f) => f.path !== "RULES.md"), { path: "RULES.md", content: (0, builder_rules_1.layer2FromAbout)(title, about) }], "Add");
            const sha = await gh.putFile(full, { path: ".github/workflows/check.yml", content: builder_1.APP_CHECK_YML }, "main", "Add automatic check");
            const done = { ...p, sha, state: "checking", message: parsed.notes || undefined };
            await putProject(done);
            log(`Builder made the app "${title}" (${full}, ${parsed.files.length} files)`);
            return { ok: true, project: done };
        }
        catch (e) {
            const m = e instanceof Error ? e.message : "Something went wrong.";
            log(`Builder could not make "${title}": ${m}`, false);
            return { ok: false, error: m };
        }
    }
    /** Asks for a change to an app Diablo made earlier. */
    async function changeApp(p, request, onStatus) {
        try {
            const gh = await api();
            const st = await load();
            onStatus("Reading the app…");
            const paths = (await gh.tree(p.repo, "main")).filter((x) => !x.startsWith(".github/") && /\.(html|css|js|json|md|txt|svg)$/.test(x));
            const cur = (0, builder_1.fitContext)(await readFiles(gh, p.repo, "main", paths));
            onStatus("Writing the change…");
            const rules = await rulesFor("app", p.repo, "main");
            const parsed = (0, builder_1.parseFiles)(await askCode((0, builder_1.changeAppPrompt)(request, cur, rules), st.model, onStatus), "app");
            if (!parsed.files.length)
                return { ok: false, error: "The AI did not give a change. Nothing was changed." };
            onStatus("Saving to GitHub…");
            const sha = await pushAll(gh, p.repo, "main", parsed.files, "Change");
            const next = { ...p, request: `${p.request}\n+ ${request}`.slice(-3000), sha, state: "checking", tries: 0, message: parsed.notes || undefined };
            await putProject(next);
            log(`Builder changed the app "${p.title}" (${parsed.files.length} files)`);
            return { ok: true, project: next };
        }
        catch (e) {
            const m = e instanceof Error ? e.message : "Something went wrong.";
            log(`Builder could not change "${p.title}": ${m}`, false);
            return { ok: false, error: m };
        }
    }
    /* ---------- change Diablo itself ---------- */
    async function buildSelfChange(title, request, onStatus) {
        try {
            if ((0, builder_1.needsClaude)(request)) {
                await addNeed(`${title}: ${request}`);
                return { ok: false, needsClaude: true, error: "That needs something only Claude can change. It is saved in the list for Claude." };
            }
            const gh = await api();
            const st = await load();
            onStatus("Looking through Diablo…");
            const all = (await gh.tree(builder_1.DIABLO_REPO, "main")).filter((x) => !(0, builder_1.pathProblem)(x, "self"));
            const picked = (0, builder_1.parsePicked)(await askCode((0, builder_1.pickPrompt)(request, all), st.model, onStatus), all);
            if (!picked.length)
                return { ok: false, error: "The AI could not tell which parts to change. Try describing it more simply." };
            const cur = (0, builder_1.fitContext)(await readFiles(gh, builder_1.DIABLO_REPO, "main", picked.filter((x) => all.includes(x))));
            onStatus("Writing the change…");
            const parsed = (0, builder_1.parseFiles)(await askCode((0, builder_1.changePrompt)(request, cur, undefined, await rulesFor("self", builder_1.DIABLO_REPO, "main")), st.model, onStatus), "self");
            if (!parsed.files.length)
                return { ok: false, error: parsed.rejected.length ? `The AI tried to change files it is not allowed to (${parsed.rejected[0].why}). Nothing was changed.` : "The AI did not give a change. Nothing was changed." };
            const branch = (0, builder_1.branchNameFor)(title);
            onStatus("Saving to a separate branch…");
            await gh.createBranch(builder_1.DIABLO_REPO, branch, "main");
            const sha = await pushAll(gh, builder_1.DIABLO_REPO, branch, parsed.files, "Diablo change");
            const p = { ...newProject("self", title, builder_1.DIABLO_REPO, branch, request), sha, state: "checking", message: parsed.notes || undefined };
            await putProject(p);
            log(`Builder wrote a change to Diablo on branch ${branch} (${parsed.files.length} files)`);
            return { ok: true, project: p };
        }
        catch (e) {
            const m = e instanceof Error ? e.message : "Something went wrong.";
            log(`Builder could not write a change to Diablo: ${m}`, false);
            return { ok: false, error: m };
        }
    }
    /* ---------- following the check (call again and again while it is open) ---------- */
    async function advance(p, onStatus = () => undefined) {
        if (p.state === "merged" || p.state === "stopped" || !p.sha)
            return p;
        try {
            const gh = await api();
            if (p.state === "checking") {
                const c = await gh.check(p.repo, p.sha);
                if (c.state === "none" || c.state === "running")
                    return p;
                if (c.state === "passed") {
                    const next = { ...p, state: "passed", message: undefined };
                    await putProject(next);
                    log(`Check passed for "${p.title}"`);
                    return await advance(next, onStatus);
                }
                if (p.tries >= builder_1.MAX_FIX_TRIES) {
                    const next = { ...p, state: "failed", message: (c.failure ?? "").slice(0, 400) };
                    await putProject(next);
                    log(`Check failed for "${p.title}" after ${p.tries} fixes`, false);
                    return next;
                }
                onStatus("The check failed. Asking the AI to fix it…");
                const st = await load();
                const tree = (await gh.tree(p.repo, p.branch)).filter((x) => p.kind === "app" ? !x.startsWith(".github/") && /\.(html|css|js|json|md|txt|svg)$/.test(x) : false);
                let cur;
                if (p.kind === "app")
                    cur = (0, builder_1.fitContext)(await readFiles(gh, p.repo, p.branch, tree));
                else {
                    const changed = await changedOnBranch(gh, p);
                    cur = (0, builder_1.fitContext)(await readFiles(gh, p.repo, p.branch, changed));
                }
                const lesson = (0, builder_rules_1.lessonFromFailure)(c.failure ?? "");
                if (lesson) {
                    await addLessonFor(lessonKey(p), lesson);
                    if (p.kind === "app") {
                        try {
                            const old = (await gh.getFile(p.repo, "LESSONS.md", p.branch))?.content ?? "# Mistakes made here before\n\n";
                            if (!old.includes(lesson))
                                await gh.putFile(p.repo, { path: "LESSONS.md", content: `${old.trimEnd()}\n- ${lesson}\n` }, p.branch, "Add a lesson");
                        }
                        catch { /* the lesson is still kept on the phone */ }
                    }
                }
                const rules = await rulesFor(p.kind, p.repo, p.branch);
                const prompt = p.kind === "app" ? (0, builder_1.fixAppPrompt)(p.request, cur, c.failure ?? "", rules) : (0, builder_1.changePrompt)(p.request, cur, c.failure ?? "", rules);
                const parsed = (0, builder_1.parseFiles)(await askCode(prompt, st.model, onStatus), p.kind);
                if (!parsed.files.length) {
                    const next = { ...p, state: "failed", message: "The AI could not fix it. " + (c.failure ?? "").slice(0, 300) };
                    await putProject(next);
                    return next;
                }
                const sha = await pushAll(gh, p.repo, p.branch, parsed.files, "Fix");
                const next = { ...p, sha, tries: p.tries + 1, state: "checking" };
                await putProject(next);
                log(`Builder fixed "${p.title}" (try ${next.tries})`);
                return next;
            }
            if (p.state === "passed" && p.merging && p.kind === "self")
                return await finishMerge(gh, p, onStatus);
            return p;
        }
        catch (e) {
            const m = e instanceof github_1.GitHubError || e instanceof Error ? e.message : "Something went wrong.";
            const next = { ...p, message: m };
            await putProject(next);
            return next;
        }
    }
    async function changedOnBranch(gh, p) {
        // The files this change touched are the ones that differ from main.
        void gh;
        try {
            const r = await env.fetch(`https://api.github.com/repos/${builder_1.DIABLO_REPO}/compare/main...${encodeURIComponent(p.branch)}`, {
                headers: { Authorization: `Bearer ${await env.getToken()}`, Accept: "application/vnd.github+json" },
            });
            const j = (await r.json());
            return (j.files ?? []).map((f) => f.filename).filter((x) => !(0, builder_1.pathProblem)(x, "self")).slice(0, 8);
        }
        catch {
            return [];
        }
    }
    /** The user said yes: bump the version (Diablo does it, not the AI), wait for the check, then merge. */
    async function startMerge(p) {
        const next = { ...p, merging: true };
        await putProject(next);
        return next;
    }
    async function finishMerge(gh, p, onStatus) {
        if (!p.bumped) {
            onStatus("Adding a new version number…");
            const cfg = await gh.getFile(builder_1.DIABLO_REPO, "app.config.ts", p.branch);
            const pkg = await gh.getFile(builder_1.DIABLO_REPO, "package.json", p.branch);
            const wn = await gh.getFile(builder_1.DIABLO_REPO, "shared/whats-new.ts", p.branch);
            const bumped = cfg ? (0, builder_1.bumpAppConfig)(cfg.content) : null;
            if (!cfg || !pkg || !wn || !bumped) {
                const next = { ...p, merging: false, message: "Could not add a version number, so nothing was merged." };
                await putProject(next);
                return next;
            }
            await gh.putFile(builder_1.DIABLO_REPO, { path: "package.json", content: (0, builder_1.bumpPackageJson)(pkg.content, bumped.version) }, p.branch, "Diablo version bump");
            await gh.putFile(builder_1.DIABLO_REPO, { path: "shared/whats-new.ts", content: (0, builder_1.addWhatsNew)(wn.content, bumped.version, p.title) }, p.branch, "Diablo version bump");
            const sha = await gh.putFile(builder_1.DIABLO_REPO, { path: "app.config.ts", content: bumped.text }, p.branch, "Diablo version bump");
            const next = { ...p, bumped: true, sha, state: "checking" };
            await putProject(next);
            return next;
        }
        onStatus("Putting the change into Diablo…");
        const n = await gh.openPull(builder_1.DIABLO_REPO, p.branch, `Diablo: ${p.title}`, `Written by Diablo's builder.\n\n${p.request}`.slice(0, 900));
        await gh.mergePull(builder_1.DIABLO_REPO, n);
        const next = { ...p, state: "merged", pr: n, merging: false };
        await putProject(next);
        log(`Builder change "${p.title}" was merged into Diablo (a new app build follows)`);
        return next;
    }
    async function stopProject(p) {
        const next = { ...p, state: "stopped", merging: false };
        await putProject(next);
        log(`Builder project "${p.title}" stopped (the files stay on GitHub)`);
        return next;
    }
    async function publishWeb(p) {
        const gh = await api();
        const url = await gh.publishPages(p.repo);
        const next = { ...p, pages: url };
        await putProject(next);
        log(`Builder published a web address for "${p.title}" (the repository is now public)`);
        return next;
    }
    return { load, setModel, addNeed, makePlan, connect, disconnect, askCode, buildNewApp, changeApp, buildSelfChange, advance, startMerge, stopProject, publishWeb, hasToken: async () => !!(await env.getToken()) };
}
exports.BRANCH_NOTE = builder_1.BRANCH_PREFIX;
