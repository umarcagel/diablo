/**
 * Diablo Builder's brain, shared by the phone and the PC app. It never touches storage, the network or the AI directly:
 * everything outside comes in through `Env`, so the same rules and the same code run on both and can be tested here.
 * (The PC runs a compiled copy: desktop/src/core/. Run `npm run pc-core` after changing this file; a test checks they match.)
 */
import {
  APP_CHECK_YML, BRANCH_PREFIX, DEFAULT_BUILD_MODEL, DIABLO_REPO, MAX_FIX_TRIES,
  addWhatsNew, branchNameFor, bumpAppConfig, bumpPackageJson, changeAppPrompt, changePrompt, fitContext, fixAppPrompt,
  needsClaude, newAppPrompt, parseFiles, parsePicked, pathProblem, pickPrompt, repoNameFor,
  type BuildFile, type Kind, type Project,
} from "./builder";
import { DIABLO_RULES, addLesson, cleanPlan, layer2FromAbout, lessonFromFailure, planPrompt, rulesBlock } from "./builder-rules";
import { github, GitHubError, type Fetch, type GitHubApi } from "./github";

export type NeedItem = { at: string; text: string };
export type BuilderState = { model: string; projects: Project[]; needs: NeedItem[]; login?: string; /** One-line lessons per project: "self" for Diablo, the repository name for an app. */ lessons?: Record<string, string[]> };
export type CodeProvider = { id: string; name: string; chatUrl: string; apiKey: string; defaultModel: string };
export type Env = {
  fetch: Fetch;
  getToken(): Promise<string | null>;
  setToken(t: string): Promise<void>;
  deleteToken(): Promise<void>;
  loadRaw(): Promise<string | null>;
  saveRaw(s: string): Promise<void>;
  /** The AI keys that may write code, in the order to try: OpenRouter, Groq, Mistral. */
  providers(): Promise<CodeProvider[]>;
  log(summary: string, ok?: boolean): void;
};
export type Outcome = { ok: true; project: Project } | { ok: false; error: string; needsClaude?: boolean };

export function validToken(raw: string): string | null {
  const t = raw.trim();
  if (t.length < 20) return "That token looks too short.";
  if (/\s/.test(t)) return "A token has no spaces. Paste only the token itself.";
  return null;
}

export function createBuilder(env: Env) {
  const log = (summary: string, ok = true) => env.log(summary, ok);

  async function load(): Promise<BuilderState> {
    try {
      const raw = await env.loadRaw();
      const s = raw ? (JSON.parse(raw) as Partial<BuilderState>) : {};
      return { model: s.model || DEFAULT_BUILD_MODEL, projects: Array.isArray(s.projects) ? s.projects : [], needs: Array.isArray(s.needs) ? s.needs : [], login: s.login, lessons: s.lessons && typeof s.lessons === "object" ? s.lessons : {} };
    } catch { return { model: DEFAULT_BUILD_MODEL, projects: [], needs: [] }; }
  }
  async function update(fn: (s: BuilderState) => void): Promise<BuilderState> { const s = await load(); fn(s); await env.saveRaw(JSON.stringify(s)); return s; }
  async function putProject(p: Project): Promise<void> {
    await update((s) => { const i = s.projects.findIndex((x) => x.id === p.id); if (i >= 0) s.projects[i] = p; else s.projects.unshift(p); });
  }
  const setModel = (model: string) => update((s) => { s.model = model.trim() || DEFAULT_BUILD_MODEL; });
  const addNeed = (text: string) => update((s) => { s.needs.unshift({ at: new Date().toISOString(), text: text.slice(0, 1500) }); });

  const lessonKey = (p: { kind: Kind; repo: string }) => (p.kind === "self" ? "self" : p.repo);
  const addLessonFor = (key: string, text: string) => update((s) => { s.lessons = { ...(s.lessons ?? {}), [key]: addLesson(s.lessons?.[key], text) }; });
  /** The rule block for one project: Layer 1 always, Layer 2 (Diablo's own, or the app's RULES.md), and the lessons so far. */
  async function rulesFor(kind: Kind, repo: string, branch: string, about?: string, title = ""): Promise<string> {
    const st = await load();
    if (kind === "self") return rulesBlock(DIABLO_RULES, st.lessons?.self);
    let layer2 = about !== undefined ? layer2FromAbout(title, about) : "";
    const lessons = [...(st.lessons?.[repo] ?? [])];
    if (about === undefined) {
      try {
        const gh = await api();
        layer2 = (await gh.getFile(repo, "RULES.md", branch))?.content ?? "";
        const les = (await gh.getFile(repo, "LESSONS.md", branch))?.content ?? "";
        for (const l of les.split("\n")) { const t = l.replace(/^[-*\s]+/, "").trim(); if (t && !t.startsWith("#") && !lessons.includes(t)) lessons.push(t); }
      } catch { /* the app has no rule file yet: Layer 1 still applies */ }
    }
    return rulesBlock(layer2, lessons);
  }

  /** Asks for the plan first, in plain words. Nothing is written anywhere. */
  async function makePlan(kind: "app" | "self" | "change", title: string, request: string, onStatus: (t: string) => void, repo = ""): Promise<{ ok: true; plan: string } | { ok: false; error: string }> {
    try {
      const st = await load();
      const rules = await rulesFor(kind === "self" ? "self" : "app", repo, "main", kind === "app" ? "" : undefined, title);
      onStatus("Thinking about the plan…");
      const plan = cleanPlan(await askCode(planPrompt(request, rules, kind), st.model, onStatus));
      if (!plan) return { ok: false, error: "The AI did not give a plan. Try again." };
      return { ok: true, plan };
    } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Something went wrong." }; }
  }

  /* ---------- token ---------- */
  async function connect(raw: string): Promise<{ ok: true; login: string } | { ok: false; error: string }> {
    const bad = validToken(raw);
    if (bad) return { ok: false, error: bad };
    try {
      const me = await github(raw.trim(), env.fetch).whoami();
      if (me.login.toLowerCase() !== "umarcagel") return { ok: false, error: `This token belongs to ${me.login}. Diablo's builder only works with the umarcagel account.` };
      await env.setToken(raw.trim());
      await update((s) => { s.login = me.login; });
      log("Builder connected to GitHub");
      return { ok: true, login: me.login };
    } catch (e) { return { ok: false, error: e instanceof Error ? e.message : "Could not reach GitHub." }; }
  }
  async function disconnect(): Promise<void> {
    await env.deleteToken().catch(() => undefined);
    log("Builder disconnected from GitHub (projects and repositories are kept)");
  }
  async function api(): Promise<GitHubApi> {
    const t = await env.getToken();
    if (!t) throw new Error("Connect GitHub first.");
    return github(t, env.fetch);
  }

  /* ---------- the AI ---------- */
  /** Asks one model for code. OpenRouter with the chosen model first; the others only if it fails. */
  async function askCode(prompt: string, model: string, onStatus: (t: string) => void): Promise<string> {
    const why: string[] = [];
    for (const p of await env.providers()) {
      const useModel = p.id === "openrouter" ? model : p.defaultModel;
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 280_000);
      try {
        const r = await (env.fetch as unknown as (u: string, i: unknown) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>)(p.chatUrl, {
          method: "POST",
          headers: { Authorization: `Bearer ${p.apiKey}`, "Content-Type": "application/json", ...(p.id === "openrouter" ? { "HTTP-Referer": "https://diablo.local", "X-Title": "Diablo" } : {}) },
          body: JSON.stringify({ model: useModel, messages: [{ role: "user", content: prompt }], max_tokens: p.id === "openrouter" ? 16000 : 8000, temperature: 0.2 }),
          signal: ctl.signal,
        });
        const data = (await r.json().catch(() => null)) as { choices?: Array<{ message?: { content?: string | null } }>; error?: { message?: string } } | null;
        if (!r.ok) {
          const m = data?.error?.message ?? "";
          why.push(`${p.name}: ${r.status === 429 ? "rate limit" : r.status === 402 ? "no credit left" : r.status === 401 ? "key rejected" : `error ${r.status}`}${m && r.status !== 429 ? ` (${m.slice(0, 80)})` : ""}`);
          onStatus(`${p.name} said no, trying the next one…`);
          continue;
        }
        const text = data?.choices?.[0]?.message?.content;
        if (text && text.trim()) return text;
        why.push(`${p.name}: empty answer`);
      } catch (e) {
        why.push(`${p.name}: ${e instanceof Error && e.name === "AbortError" ? "took too long" : "not reachable"}`);
      } finally { clearTimeout(timer); }
    }
    throw new Error(why.length ? `The AI could not do it. ${why.join("; ")}.` : "Add an OpenRouter key first (Menu > AI providers).");
  }

  const newProject = (kind: Kind, title: string, repo: string, branch: string, request: string): Project => ({
    id: Date.now().toString(36), kind, title: title.trim().slice(0, 60) || "Untitled", repo, branch, request,
    createdAt: new Date().toISOString(), state: "working", tries: 0,
  });

  async function readFiles(gh: GitHubApi, repo: string, branch: string, paths: string[]): Promise<BuildFile[]> {
    const out: BuildFile[] = [];
    for (const p of paths) {
      const f = await gh.getFile(repo, p, branch).catch(() => null);
      if (f) out.push({ path: p, content: f.content });
    }
    return out;
  }

  async function pushAll(gh: GitHubApi, repo: string, branch: string, files: BuildFile[], message: string): Promise<string> {
    let sha = "";
    for (const f of files) sha = await gh.putFile(repo, f, branch, `${message}: ${f.path}`);
    return sha;
  }

  /* ---------- new app ---------- */
  async function buildNewApp(title: string, request: string, onStatus: (t: string) => void, about?: string): Promise<Outcome> {
    try {
      if (needsClaude(request)) { await addNeed(`${title}: ${request}`); return { ok: false, needsClaude: true, error: "A web app cannot do that. It is saved in the list for Claude." }; }
      const gh = await api();
      const st = await load();
      onStatus("Writing the app…");
      const rules = rulesBlock(layer2FromAbout(title, about), []);
      let parsed = parseFiles(await askCode(newAppPrompt(request, rules), st.model, onStatus), "app");
      if (!parsed.files.some((f) => f.path === "index.html")) {
        onStatus("Trying once more…");
        parsed = parseFiles(await askCode(newAppPrompt(request, rules), st.model, onStatus), "app");
      }
      if (!parsed.files.some((f) => f.path === "index.html")) return { ok: false, error: "The AI did not write a usable app. Nothing was created. Try again or describe it differently." };
      onStatus("Making your private repository…");
      const taken = await gh.listAppRepos().catch(() => [] as string[]);
      const name = repoNameFor(title, taken.map((t) => t.split("/")[1]));
      const { full } = await gh.createRepo(name, `Made by Diablo: ${title}`.slice(0, 100));
      const p = newProject("app", title, full, "main", request);
      await putProject(p);
      onStatus("Saving the files to GitHub…");
      await pushAll(gh, full, "main", [...parsed.files.filter((f) => f.path !== "RULES.md"), { path: "RULES.md", content: layer2FromAbout(title, about) }], "Add");
      const sha = await gh.putFile(full, { path: ".github/workflows/check.yml", content: APP_CHECK_YML }, "main", "Add automatic check");
      const done: Project = { ...p, sha, state: "checking", message: parsed.notes || undefined };
      await putProject(done);
      log(`Builder made the app "${title}" (${full}, ${parsed.files.length} files)`);
      return { ok: true, project: done };
    } catch (e) {
      const m = e instanceof Error ? e.message : "Something went wrong.";
      log(`Builder could not make "${title}": ${m}`, false);
      return { ok: false, error: m };
    }
  }

  /** Asks for a change to an app Diablo made earlier. */
  async function changeApp(p: Project, request: string, onStatus: (t: string) => void): Promise<Outcome> {
    try {
      const gh = await api();
      const st = await load();
      onStatus("Reading the app…");
      const paths = (await gh.tree(p.repo, "main")).filter((x) => !x.startsWith(".github/") && /\.(html|css|js|json|md|txt|svg)$/.test(x));
      const cur = fitContext(await readFiles(gh, p.repo, "main", paths));
      onStatus("Writing the change…");
      const rules = await rulesFor("app", p.repo, "main");
      const parsed = parseFiles(await askCode(changeAppPrompt(request, cur, rules), st.model, onStatus), "app");
      if (!parsed.files.length) return { ok: false, error: "The AI did not give a change. Nothing was changed." };
      onStatus("Saving to GitHub…");
      const sha = await pushAll(gh, p.repo, "main", parsed.files, "Change");
      const next: Project = { ...p, request: `${p.request}\n+ ${request}`.slice(-3000), sha, state: "checking", tries: 0, message: parsed.notes || undefined };
      await putProject(next);
      log(`Builder changed the app "${p.title}" (${parsed.files.length} files)`);
      return { ok: true, project: next };
    } catch (e) {
      const m = e instanceof Error ? e.message : "Something went wrong.";
      log(`Builder could not change "${p.title}": ${m}`, false);
      return { ok: false, error: m };
    }
  }

  /* ---------- change Diablo itself ---------- */
  async function buildSelfChange(title: string, request: string, onStatus: (t: string) => void): Promise<Outcome> {
    try {
      if (needsClaude(request)) { await addNeed(`${title}: ${request}`); return { ok: false, needsClaude: true, error: "That needs something only Claude can change. It is saved in the list for Claude." }; }
      const gh = await api();
      const st = await load();
      onStatus("Looking through Diablo…");
      const all = (await gh.tree(DIABLO_REPO, "main")).filter((x) => !pathProblem(x, "self"));
      const picked = parsePicked(await askCode(pickPrompt(request, all), st.model, onStatus), all);
      if (!picked.length) return { ok: false, error: "The AI could not tell which parts to change. Try describing it more simply." };
      const cur = fitContext(await readFiles(gh, DIABLO_REPO, "main", picked.filter((x) => all.includes(x))));
      onStatus("Writing the change…");
      const parsed = parseFiles(await askCode(changePrompt(request, cur, undefined, await rulesFor("self", DIABLO_REPO, "main")), st.model, onStatus), "self");
      if (!parsed.files.length) return { ok: false, error: parsed.rejected.length ? `The AI tried to change files it is not allowed to (${parsed.rejected[0].why}). Nothing was changed.` : "The AI did not give a change. Nothing was changed." };
      const branch = branchNameFor(title);
      onStatus("Saving to a separate branch…");
      await gh.createBranch(DIABLO_REPO, branch, "main");
      const sha = await pushAll(gh, DIABLO_REPO, branch, parsed.files, "Diablo change");
      const p: Project = { ...newProject("self", title, DIABLO_REPO, branch, request), sha, state: "checking", message: parsed.notes || undefined };
      await putProject(p);
      log(`Builder wrote a change to Diablo on branch ${branch} (${parsed.files.length} files)`);
      return { ok: true, project: p };
    } catch (e) {
      const m = e instanceof Error ? e.message : "Something went wrong.";
      log(`Builder could not write a change to Diablo: ${m}`, false);
      return { ok: false, error: m };
    }
  }

  /* ---------- following the check (call again and again while it is open) ---------- */
  async function advance(p: Project, onStatus: (t: string) => void = () => undefined): Promise<Project> {
    if (p.state === "merged" || p.state === "stopped" || !p.sha) return p;
    try {
      const gh = await api();
      if (p.state === "checking") {
        const c = await gh.check(p.repo, p.sha);
        if (c.state === "none" || c.state === "running") return p;
        if (c.state === "passed") {
          const next: Project = { ...p, state: "passed", message: undefined };
          await putProject(next);
          log(`Check passed for "${p.title}"`);
          return await advance(next, onStatus);
        }
        if (p.tries >= MAX_FIX_TRIES) {
          const next: Project = { ...p, state: "failed", message: (c.failure ?? "").slice(0, 400) };
          await putProject(next);
          log(`Check failed for "${p.title}" after ${p.tries} fixes`, false);
          return next;
        }
        onStatus("The check failed. Asking the AI to fix it…");
        const st = await load();
        const tree = (await gh.tree(p.repo, p.branch)).filter((x) => p.kind === "app" ? !x.startsWith(".github/") && /\.(html|css|js|json|md|txt|svg)$/.test(x) : false);
        let cur: BuildFile[];
        if (p.kind === "app") cur = fitContext(await readFiles(gh, p.repo, p.branch, tree));
        else {
          const changed = await changedOnBranch(gh, p);
          cur = fitContext(await readFiles(gh, p.repo, p.branch, changed));
        }
        const lesson = lessonFromFailure(c.failure ?? "");
        if (lesson) {
          await addLessonFor(lessonKey(p), lesson);
          if (p.kind === "app") {
            try {
              const old = (await gh.getFile(p.repo, "LESSONS.md", p.branch))?.content ?? "# Mistakes made here before\n\n";
              if (!old.includes(lesson)) await gh.putFile(p.repo, { path: "LESSONS.md", content: `${old.trimEnd()}\n- ${lesson}\n` }, p.branch, "Add a lesson");
            } catch { /* the lesson is still kept on the phone */ }
          }
        }
        const rules = await rulesFor(p.kind, p.repo, p.branch);
        const prompt = p.kind === "app" ? fixAppPrompt(p.request, cur, c.failure ?? "", rules) : changePrompt(p.request, cur, c.failure ?? "", rules);
        const parsed = parseFiles(await askCode(prompt, st.model, onStatus), p.kind);
        if (!parsed.files.length) {
          const next: Project = { ...p, state: "failed", message: "The AI could not fix it. " + (c.failure ?? "").slice(0, 300) };
          await putProject(next);
          return next;
        }
        const sha = await pushAll(gh, p.repo, p.branch, parsed.files, "Fix");
        const next: Project = { ...p, sha, tries: p.tries + 1, state: "checking" };
        await putProject(next);
        log(`Builder fixed "${p.title}" (try ${next.tries})`);
        return next;
      }
      if (p.state === "passed" && p.merging && p.kind === "self") return await finishMerge(gh, p, onStatus);
      return p;
    } catch (e) {
      const m = e instanceof GitHubError || e instanceof Error ? e.message : "Something went wrong.";
      const next: Project = { ...p, message: m };
      await putProject(next);
      return next;
    }
  }

  async function changedOnBranch(gh: GitHubApi, p: Project): Promise<string[]> {
    // The files this change touched are the ones that differ from main.
    void gh;
    try {
      const r = await env.fetch(`https://api.github.com/repos/${DIABLO_REPO}/compare/main...${encodeURIComponent(p.branch)}`, {
        headers: { Authorization: `Bearer ${await env.getToken()}`, Accept: "application/vnd.github+json" },
      });
      const j = (await r.json()) as { files?: Array<{ filename: string }> };
      return (j.files ?? []).map((f) => f.filename).filter((x) => !pathProblem(x, "self")).slice(0, 8);
    } catch { return []; }
  }

  /** The user said yes: bump the version (Diablo does it, not the AI), wait for the check, then merge. */
  async function startMerge(p: Project): Promise<Project> {
    const next: Project = { ...p, merging: true };
    await putProject(next);
    return next;
  }

  async function finishMerge(gh: GitHubApi, p: Project, onStatus: (t: string) => void): Promise<Project> {
    if (!p.bumped) {
      onStatus("Adding a new version number…");
      const cfg = await gh.getFile(DIABLO_REPO, "app.config.ts", p.branch);
      const pkg = await gh.getFile(DIABLO_REPO, "package.json", p.branch);
      const wn = await gh.getFile(DIABLO_REPO, "shared/whats-new.ts", p.branch);
      const bumped = cfg ? bumpAppConfig(cfg.content) : null;
      if (!cfg || !pkg || !wn || !bumped) {
        const next: Project = { ...p, merging: false, message: "Could not add a version number, so nothing was merged." };
        await putProject(next);
        return next;
      }
      await gh.putFile(DIABLO_REPO, { path: "package.json", content: bumpPackageJson(pkg.content, bumped.version) }, p.branch, "Diablo version bump");
      await gh.putFile(DIABLO_REPO, { path: "shared/whats-new.ts", content: addWhatsNew(wn.content, bumped.version, p.title) }, p.branch, "Diablo version bump");
      const sha = await gh.putFile(DIABLO_REPO, { path: "app.config.ts", content: bumped.text }, p.branch, "Diablo version bump");
      const next: Project = { ...p, bumped: true, sha, state: "checking" };
      await putProject(next);
      return next;
    }
    onStatus("Putting the change into Diablo…");
    const n = await gh.openPull(DIABLO_REPO, p.branch, `Diablo: ${p.title}`, `Written by Diablo's builder.\n\n${p.request}`.slice(0, 900));
    await gh.mergePull(DIABLO_REPO, n);
    const next: Project = { ...p, state: "merged", pr: n, merging: false };
    await putProject(next);
    log(`Builder change "${p.title}" was merged into Diablo (a new app build follows)`);
    return next;
  }

  async function stopProject(p: Project): Promise<Project> {
    const next: Project = { ...p, state: "stopped", merging: false };
    await putProject(next);
    log(`Builder project "${p.title}" stopped (the files stay on GitHub)`);
    return next;
  }

  async function publishWeb(p: Project): Promise<Project> {
    const gh = await api();
    const url = await gh.publishPages(p.repo);
    const next: Project = { ...p, pages: url };
    await putProject(next);
    log(`Builder published a web address for "${p.title}" (the repository is now public)`);
    return next;
  }

  return { load, setModel, addNeed, makePlan, connect, disconnect, askCode, buildNewApp, changeApp, buildSelfChange, advance, startMerge, stopProject, publishWeb, hasToken: async () => !!(await env.getToken()) };
}
export type Builder = ReturnType<typeof createBuilder>;
export const BRANCH_NOTE = BRANCH_PREFIX;
export type { Kind, BuildFile };
