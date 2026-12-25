/** Small GitHub client for Diablo Builder. The network call is passed in, so tests can fake it. Never logs the token. */
import { repoAllowed, type BuildFile } from "./builder";

export type Fetch = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown>; headers?: { get: (k: string) => string | null } }>;

export class GitHubError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

const API = "https://api.github.com";

const b64 = (s: string): string => {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
};
const unb64 = (s: string): string => {
  const bin = atob(s.replace(/\s+/g, ""));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
};
export const encode64 = b64;
export const decode64 = unb64;

export function friendly(status: number, message: string): string {
  if (status === 401) return "GitHub did not accept the token. Make a new one and paste it again.";
  if (status === 403 && /rate limit/i.test(message)) return "GitHub says too many requests. Try again in a few minutes.";
  if (status === 403 || status === 404) return "GitHub says this token cannot do that. It needs the repo and workflow permissions.";
  if (status === 422 && /already exists/i.test(message)) return "A repository with that name already exists.";
  if (status === 409) return "GitHub says the files changed in the meantime. Try again.";
  return `GitHub said no (${status}). ${message}`.slice(0, 200);
}

export type Check = { state: "none" | "running" | "passed" | "failed"; runId?: number };

export function github(token: string, doFetch: Fetch) {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const r = await doFetch(path.startsWith("http") ? path : API + path, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await r.json().catch(() => null)) as unknown;
    if (!r.ok) throw new GitHubError(friendly(r.status, String((data as { message?: string } | null)?.message ?? "")), r.status);
    return data as T;
  }
  const guard = (repo: string) => { if (!repoAllowed(repo)) throw new GitHubError("Diablo is not allowed to use that repository.", 0); };
  const enc = (p: string) => p.split("/").map(encodeURIComponent).join("/");

  return {
    async whoami(): Promise<{ login: string }> {
      const u = await call<{ login: string }>("GET", "/user");
      return { login: u.login };
    },
    /** Makes a new, private repository for an app Diablo builds. */
    async createRepo(name: string, description: string): Promise<{ full: string }> {
      const full = `${(await this.whoami()).login}/${name}`;
      guard(full);
      const r = await call<{ full_name: string }>("POST", "/user/repos", { name, description: description.slice(0, 200), private: true, auto_init: true });
      return { full: r.full_name };
    },
    async listAppRepos(): Promise<string[]> {
      const list = await call<Array<{ full_name: string }>>("GET", "/user/repos?per_page=100&sort=updated&affiliation=owner");
      return list.map((r) => r.full_name).filter((n) => repoAllowed(n) && n !== "umarcagel/diablo");
    },
    async defaultBranch(repo: string): Promise<string> {
      guard(repo);
      return (await call<{ default_branch: string }>("GET", `/repos/${repo}`)).default_branch;
    },
    async headSha(repo: string, branch: string): Promise<string> {
      guard(repo);
      return (await call<{ object: { sha: string } }>("GET", `/repos/${repo}/git/ref/heads/${enc(branch)}`)).object.sha;
    },
    async createBranch(repo: string, branch: string, from: string): Promise<void> {
      guard(repo);
      const sha = await this.headSha(repo, from);
      try { await call("POST", `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha }); }
      catch (e) { if (!(e instanceof GitHubError && e.status === 422)) throw e; }
    },
    async tree(repo: string, branch: string): Promise<string[]> {
      guard(repo);
      const t = await call<{ tree: Array<{ path: string; type: string }> }>("GET", `/repos/${repo}/git/trees/${enc(branch)}?recursive=1`);
      return t.tree.filter((x) => x.type === "blob").map((x) => x.path);
    },
    async getFile(repo: string, path: string, branch: string): Promise<{ content: string; sha: string } | null> {
      guard(repo);
      try {
        const f = await call<{ content: string; sha: string }>("GET", `/repos/${repo}/contents/${enc(path)}?ref=${encodeURIComponent(branch)}`);
        return { content: unb64(f.content), sha: f.sha };
      } catch (e) {
        if (e instanceof GitHubError && e.status === 404) return null;
        throw e;
      }
    },
    /** Writes one file as one commit on the branch (new or changed). Returns the commit id. */
    async putFile(repo: string, f: BuildFile, branch: string, message: string): Promise<string> {
      guard(repo);
      const old = await this.getFile(repo, f.path, branch).catch(() => null);
      if (old && old.content === f.content) return await this.headSha(repo, branch);
      const r = await call<{ commit: { sha: string } }>("PUT", `/repos/${repo}/contents/${enc(f.path)}`, {
        message: message.slice(0, 120), content: b64(f.content), branch, ...(old ? { sha: old.sha } : {}),
      });
      return r.commit.sha;
    },
    /** Result of the automatic check for a commit: our check workflow's run, and the failure text it left as a comment. */
    async check(repo: string, sha: string): Promise<Check & { failure?: string }> {
      guard(repo);
      const runs = await call<{ workflow_runs: Array<{ id: number; head_sha: string; status: string; conclusion: string | null; name: string }> }>("GET", `/repos/${repo}/actions/runs?head_sha=${sha}&per_page=20`);
      const mine = runs.workflow_runs.filter((r) => /check/i.test(r.name));
      if (mine.length === 0) return { state: "none" };
      const run = mine[0];
      if (run.status !== "completed") return { state: "running", runId: run.id };
      if (run.conclusion === "success") return { state: "passed", runId: run.id };
      let failure = "";
      try {
        const cs = await call<Array<{ body: string }>>("GET", `/repos/${repo}/commits/${sha}/comments`);
        failure = cs.map((c) => c.body).filter((b) => b.startsWith("CHECK FAILED")).pop() ?? "";
      } catch { /* the comment is a bonus */ }
      return { state: "failed", runId: run.id, failure: failure.replace(/^CHECK FAILED\s*/, "") || `The check ended with: ${run.conclusion}.` };
    },
    async openPull(repo: string, branch: string, title: string, body: string): Promise<number> {
      guard(repo);
      const base = await this.defaultBranch(repo);
      const existing = await call<Array<{ number: number }>>("GET", `/repos/${repo}/pulls?head=${encodeURIComponent(repo.split("/")[0] + ":" + branch)}&state=open`);
      if (existing[0]) return existing[0].number;
      return (await call<{ number: number }>("POST", `/repos/${repo}/pulls`, { title: title.slice(0, 100), head: branch, base, body: body.slice(0, 1000) })).number;
    },
    async mergePull(repo: string, n: number): Promise<void> {
      guard(repo);
      await call("PUT", `/repos/${repo}/pulls/${n}/merge`, { merge_method: "squash" });
    },
    /** Turns on a web address for an app (this makes the repository public; the caller must have asked first). */
    async publishPages(repo: string): Promise<string> {
      guard(repo);
      if (repo === "umarcagel/diablo") throw new GitHubError("Not for Diablo itself.", 0);
      await call("PATCH", `/repos/${repo}`, { private: false });
      try { await call("POST", `/repos/${repo}/pages`, { source: { branch: "main", path: "/" } }); }
      catch (e) { if (!(e instanceof GitHubError && (e.status === 409 || e.status === 422))) throw e; }
      const [o, n] = repo.split("/");
      return `https://${o}.github.io/${n}/`;
    },
  };
}

export type GitHubApi = ReturnType<typeof github>;
