"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decode64 = exports.encode64 = exports.GitHubError = void 0;
exports.friendly = friendly;
exports.github = github;
/** Small GitHub client for Diablo Builder. The network call is passed in, so tests can fake it. Never logs the token. */
const builder_1 = require("./builder");
class GitHubError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}
exports.GitHubError = GitHubError;
const API = "https://api.github.com";
const b64 = (s) => {
    const bytes = new TextEncoder().encode(s);
    let bin = "";
    for (let i = 0; i < bytes.length; i += 0x8000)
        bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(bin);
};
const unb64 = (s) => {
    const bin = atob(s.replace(/\s+/g, ""));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++)
        bytes[i] = bin.charCodeAt(i);
    return new TextDecoder().decode(bytes);
};
exports.encode64 = b64;
exports.decode64 = unb64;
function friendly(status, message) {
    if (status === 401)
        return "GitHub did not accept the token. Make a new one and paste it again.";
    if (status === 403 && /rate limit/i.test(message))
        return "GitHub says too many requests. Try again in a few minutes.";
    if (status === 403 || status === 404)
        return "GitHub says this token cannot do that. It needs the repo and workflow permissions.";
    if (status === 422 && /already exists/i.test(message))
        return "A repository with that name already exists.";
    if (status === 409)
        return "GitHub says the files changed in the meantime. Try again.";
    return `GitHub said no (${status}). ${message}`.slice(0, 200);
}
function github(token, doFetch) {
    async function call(method, path, body) {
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
        const data = (await r.json().catch(() => null));
        if (!r.ok)
            throw new GitHubError(friendly(r.status, String(data?.message ?? "")), r.status);
        return data;
    }
    const guard = (repo) => { if (!(0, builder_1.repoAllowed)(repo))
        throw new GitHubError("Diablo is not allowed to use that repository.", 0); };
    const enc = (p) => p.split("/").map(encodeURIComponent).join("/");
    return {
        async whoami() {
            const u = await call("GET", "/user");
            return { login: u.login };
        },
        /** Makes a new, private repository for an app Diablo builds. */
        async createRepo(name, description) {
            const full = `${(await this.whoami()).login}/${name}`;
            guard(full);
            const r = await call("POST", "/user/repos", { name, description: description.slice(0, 200), private: true, auto_init: true });
            return { full: r.full_name };
        },
        async listAppRepos() {
            const list = await call("GET", "/user/repos?per_page=100&sort=updated&affiliation=owner");
            return list.map((r) => r.full_name).filter((n) => (0, builder_1.repoAllowed)(n) && n !== "umarcagel/diablo");
        },
        async defaultBranch(repo) {
            guard(repo);
            return (await call("GET", `/repos/${repo}`)).default_branch;
        },
        async headSha(repo, branch) {
            guard(repo);
            return (await call("GET", `/repos/${repo}/git/ref/heads/${enc(branch)}`)).object.sha;
        },
        async createBranch(repo, branch, from) {
            guard(repo);
            const sha = await this.headSha(repo, from);
            try {
                await call("POST", `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha });
            }
            catch (e) {
                if (!(e instanceof GitHubError && e.status === 422))
                    throw e;
            }
        },
        async tree(repo, branch) {
            guard(repo);
            const t = await call("GET", `/repos/${repo}/git/trees/${enc(branch)}?recursive=1`);
            return t.tree.filter((x) => x.type === "blob").map((x) => x.path);
        },
        async getFile(repo, path, branch) {
            guard(repo);
            try {
                const f = await call("GET", `/repos/${repo}/contents/${enc(path)}?ref=${encodeURIComponent(branch)}`);
                return { content: unb64(f.content), sha: f.sha };
            }
            catch (e) {
                if (e instanceof GitHubError && e.status === 404)
                    return null;
                throw e;
            }
        },
        /** Writes one file as one commit on the branch (new or changed). Returns the commit id. */
        async putFile(repo, f, branch, message) {
            guard(repo);
            const old = await this.getFile(repo, f.path, branch).catch(() => null);
            if (old && old.content === f.content)
                return await this.headSha(repo, branch);
            const r = await call("PUT", `/repos/${repo}/contents/${enc(f.path)}`, {
                message: message.slice(0, 120), content: b64(f.content), branch, ...(old ? { sha: old.sha } : {}),
            });
            return r.commit.sha;
        },
        /** Result of the automatic check for a commit: our check workflow's run, and the failure text it left as a comment. */
        async check(repo, sha) {
            guard(repo);
            const runs = await call("GET", `/repos/${repo}/actions/runs?head_sha=${sha}&per_page=20`);
            const mine = runs.workflow_runs.filter((r) => /check/i.test(r.name));
            if (mine.length === 0)
                return { state: "none" };
            const run = mine[0];
            if (run.status !== "completed")
                return { state: "running", runId: run.id };
            if (run.conclusion === "success")
                return { state: "passed", runId: run.id };
            let failure = "";
            try {
                const cs = await call("GET", `/repos/${repo}/commits/${sha}/comments`);
                failure = cs.map((c) => c.body).filter((b) => b.startsWith("CHECK FAILED")).pop() ?? "";
            }
            catch { /* the comment is a bonus */ }
            return { state: "failed", runId: run.id, failure: failure.replace(/^CHECK FAILED\s*/, "") || `The check ended with: ${run.conclusion}.` };
        },
        async openPull(repo, branch, title, body) {
            guard(repo);
            const base = await this.defaultBranch(repo);
            const existing = await call("GET", `/repos/${repo}/pulls?head=${encodeURIComponent(repo.split("/")[0] + ":" + branch)}&state=open`);
            if (existing[0])
                return existing[0].number;
            return (await call("POST", `/repos/${repo}/pulls`, { title: title.slice(0, 100), head: branch, base, body: body.slice(0, 1000) })).number;
        },
        async mergePull(repo, n) {
            guard(repo);
            await call("PUT", `/repos/${repo}/pulls/${n}/merge`, { merge_method: "squash" });
        },
        /** Turns on a web address for an app (this makes the repository public; the caller must have asked first). */
        async publishPages(repo) {
            guard(repo);
            if (repo === "umarcagel/diablo")
                throw new GitHubError("Not for Diablo itself.", 0);
            await call("PATCH", `/repos/${repo}`, { private: false });
            try {
                await call("POST", `/repos/${repo}/pages`, { source: { branch: "main", path: "/" } });
            }
            catch (e) {
                if (!(e instanceof GitHubError && (e.status === 409 || e.status === 422)))
                    throw e;
            }
            const [o, n] = repo.split("/");
            return `https://${o}.github.io/${n}/`;
        },
    };
}
