import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createBuilder, type Env } from "../shared/builder-engine";
import { encode64 } from "../shared/github";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

type Call = { method: string; url: string; body?: Record<string, unknown> };
function setup(opts: { login?: string; ai?: Array<{ status: number; text?: string }>; providers?: number } = {}) {
  const calls: Call[] = []; const logs: string[] = [];
  let token: string | null = null; let raw: string | null = null; const aiQueue = [...(opts.ai ?? [])];
  const written: Record<string, string> = {};
  const fetchFn = async (url: string, init?: { method?: string; body?: string }) => {
    const method = init?.method ?? "GET";
    calls.push({ method, url, body: init?.body ? JSON.parse(init.body) : undefined });
    const r = (data: unknown, status = 200) => ({ ok: status < 300, status, json: async () => data });
    if (/chat\/completions/.test(url)) { const a = aiQueue.shift() ?? { status: 500 }; return r(a.status === 200 ? { choices: [{ message: { content: a.text } }] } : { error: { message: "no" } }, a.status); }
    if (method === "GET" && /\/user$/.test(url)) return r({ login: opts.login ?? "umarcagel" });
    if (method === "GET" && /\/user\/repos/.test(url)) return r([]);
    if (method === "POST" && /\/user\/repos$/.test(url)) return r({ full_name: `umarcagel/${(JSON.parse(init!.body!) as { name: string }).name}` });
    if (method === "GET" && /\/contents\//.test(url)) return r({ message: "Not Found" }, 404);
    if (method === "PUT" && /\/contents\//.test(url)) { written[decodeURIComponent(url.split("/contents/")[1])] = "x"; return r({ commit: { sha: "sha" + Object.keys(written).length } }); }
    return r({ message: "Not Found" }, 404);
  };
  const env: Env = {
    fetch: fetchFn as never, getToken: async () => token, setToken: async (t) => { token = t; }, deleteToken: async () => { token = null; },
    loadRaw: async () => raw, saveRaw: async (s) => { raw = s; },
    providers: async () => [{ id: "openrouter", name: "OpenRouter", chatUrl: "https://or/chat/completions", apiKey: "k1", defaultModel: "m" }, { id: "groq", name: "Groq", chatUrl: "https://groq/chat/completions", apiKey: "k2", defaultModel: "g" }].slice(0, opts.providers ?? 2),
    log: (s, o = true) => logs.push((o ? "ok " : "bad ") + s),
  };
  return { b: createBuilder(env), calls, logs, written, getToken: () => token };
}
const app = (extra = "") => `=== FILE: index.html ===\n<html><body>hi${extra}</body></html>\n=== END FILE ===\n`;

(async () => {
  // The wrong GitHub account is refused and nothing is saved
  let s = setup({ login: "someone-else" });
  let r = await s.b.connect("x".repeat(30));
  ok(!r.ok && s.getToken() === null, "a token from another account is refused and not kept");
  s = setup();
  r = await s.b.connect("x".repeat(30));
  ok(r.ok && s.getToken() === "x".repeat(30), "the right account connects");
  ok(!(await s.b.connect("short")).ok, "a short token is refused");

  // New app: AI falls back to the next key, repo is private-created, files and check workflow saved
  s = setup({ ai: [{ status: 429 }, { status: 200, text: app() }] });
  await s.b.connect("x".repeat(30));
  const out = await s.b.buildNewApp("Tip Calc", "a tip calculator", () => undefined);
  ok(out.ok && out.project.repo === "umarcagel/diablo-app-tip-calc", "the app repo is made with a tidy name");
  ok(!!s.written["index.html"] && !!s.written[".github/workflows/check.yml"], "the app files and the check workflow are saved");
  ok(s.calls.filter((c) => /chat\/completions/.test(c.url)).length === 2, "the second AI key is used after the first says no");
  ok((await s.b.load()).projects.length === 1, "the project is kept in the list");
  ok(s.logs.some((l) => /made the app/.test(l)), "it is written to the activity log");

  // No usable app: nothing is created
  s = setup({ ai: [{ status: 200, text: "sorry" }, { status: 200, text: "sorry" }] });
  await s.b.connect("x".repeat(30));
  const none = await s.b.buildNewApp("X", "an app", () => undefined);
  ok(!none.ok && !s.calls.some((c) => c.method === "POST" && /\/user\/repos$/.test(c.url)), "no repo is made when the AI gives nothing usable");

  // Things a web app cannot do go to the Claude list
  s = setup(); await s.b.connect("x".repeat(30));
  const nat = await s.b.buildNewApp("Cam", "an android app with a kotlin native module", () => undefined);
  ok(!nat.ok && !!(nat as { needsClaude?: boolean }).needsClaude && (await s.b.load()).needs.length === 1, "native requests are saved for Claude");

  // Never anything but writes on a branch for Diablo itself, and nothing is deleted
  ok(!s.calls.some((c) => c.method === "DELETE"), "nothing is ever deleted");
  ok(!s.calls.some((c) => c.method === "PUT" && /umarcagel\/diablo\/contents/.test(c.url)), "nothing is written to Diablo itself without a branch");

  // The PC copy is exactly what the shared source compiles to
  const dir = mkdtempSync(join(tmpdir(), "pccore-"));
  execFileSync("npx", ["tsc", "-p", "scripts/pc-core.tsconfig.json", "--outDir", dir], { stdio: "pipe" });
  const same = readdirSync(dir).every((f) => readFileSync(join(dir, f), "utf8") === readFileSync(join("desktop/src/core", f), "utf8"));
  ok(same && readdirSync(dir).length === readdirSync("desktop/src/core").length, "desktop/src/core is up to date (run: npm run pc-core)");
  void encode64;
  console.log(bad ? `${bad} failed` : "all passed");
  process.exit(bad ? 1 : 0);
})();
