import { decode64, encode64, github, GitHubError, type Fetch } from "../shared/github";
let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };

type Call = { method: string; url: string; body?: Record<string, unknown>; auth?: string };
function fake(routes: Array<[RegExp, unknown, number?]>) {
  const calls: Call[] = [];
  const f: Fetch = async (url, init) => {
    calls.push({ method: init?.method ?? "GET", url, body: init?.body ? JSON.parse(init.body) : undefined, auth: init?.headers?.Authorization });
    for (const [re, data, status] of routes) if (re.test((init?.method ?? "GET") + " " + url)) return { ok: (status ?? 200) < 300, status: status ?? 200, json: async () => data };
    return { ok: false, status: 404, json: async () => ({ message: "Not Found" }) };
  };
  return { f, calls };
}
const rejects = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { return e as Error; } };

(async () => {
  ok(decode64(encode64("héllo ✓ 😀")) === "héllo ✓ 😀", "text with accents and emoji survives the file encoding");

  // Making a repo: private, under the right account, never anywhere else
  let t = fake([[/GET .*\/user$/, { login: "umarcagel" }], [/POST .*\/user\/repos/, { full_name: "umarcagel/diablo-app-tips" }]]);
  let gh = github("tok", t.f);
  const r = await gh.createRepo("diablo-app-tips", "x");
  ok(r.full === "umarcagel/diablo-app-tips", "a repo is created");
  const body = t.calls.find((c) => c.method === "POST")!.body!;
  ok(body.private === true, "new repos are private");
  ok(t.calls.every((c) => c.auth === "Bearer tok"), "the token is sent as a bearer header only");
  ok(t.calls.every((c) => !c.url.includes("tok")), "the token is never in a web address");

  t = fake([[/GET .*\/user$/, { login: "someone-else" }]]);
  let e = await rejects(github("tok", t.f).createRepo("diablo-app-tips", "x"));
  ok(e instanceof GitHubError && !t.calls.some((c) => c.method === "POST"), "a token of another account cannot make repos");
  e = await rejects(github("tok", fake([[/GET .*\/user$/, { login: "umarcagel" }]]).f).createRepo("my-other-repo", "x"));
  ok(e instanceof GitHubError, "a repo without the diablo-app- name is refused");

  // Guard on every call
  gh = github("tok", fake([]).f);
  for (const repo of ["umarcagel/diablo-personal", "umarcagel/anything", "other/diablo-app-x"]) {
    e = await rejects(gh.putFile(repo, { path: "a.txt", content: "x" }, "main", "m"));
    ok(e instanceof GitHubError, `writing to ${repo} is refused before any network call`);
  }
  e = await rejects(gh.publishPages("umarcagel/diablo"));
  ok(e instanceof GitHubError, "Diablo's own repo can never be made public by the builder");

  // putFile: new file, changed file, identical file
  t = fake([
    [/GET .*contents\/a\.txt/, { content: encode64("old"), sha: "S1" }],
    [/GET .*contents\/same\.txt/, { content: encode64("same"), sha: "S2" }],
    [/GET .*contents\/new\.txt/, { message: "Not Found" }, 404],
    [/GET .*git\/ref\/heads\/main/, { object: { sha: "HEAD" } }],
    [/PUT .*contents\//, { commit: { sha: "C1" } }],
  ]);
  gh = github("tok", t.f);
  ok(await gh.putFile("umarcagel/diablo-app-x", { path: "a.txt", content: "new" }, "main", "m") === "C1" && t.calls.find((c) => c.method === "PUT")!.body!.sha === "S1", "a changed file sends the old file's id");
  const n0 = t.calls.length;
  ok(await gh.putFile("umarcagel/diablo-app-x", { path: "same.txt", content: "same" }, "main", "m") === "HEAD" && !t.calls.slice(n0).some((c) => c.method === "PUT"), "an identical file makes no commit");
  await gh.putFile("umarcagel/diablo-app-x", { path: "new.txt", content: "z" }, "main", "m");
  ok(t.calls.filter((c) => c.method === "PUT").pop()!.body!.sha === undefined, "a new file sends no old id");

  // Check results
  const runs = (list: unknown[]) => fake([[/GET .*actions\/runs/, { workflow_runs: list }], [/GET .*commits\/.*\/comments/, [{ body: "CHECK FAILED\nTEST FAILED: tests/x.test.ts" }]]]);
  ok((await github("t", runs([]).f).check("umarcagel/diablo-app-x", "s")).state === "none", "no run yet = none");
  ok((await github("t", runs([{ id: 1, head_sha: "s", status: "in_progress", conclusion: null, name: "Check" }]).f).check("umarcagel/diablo-app-x", "s")).state === "running", "a running check is running");
  ok((await github("t", runs([{ id: 1, head_sha: "s", status: "completed", conclusion: "success", name: "Check" }]).f).check("umarcagel/diablo-app-x", "s")).state === "passed", "a green check is passed");
  const failed = await github("t", runs([{ id: 1, head_sha: "s", status: "completed", conclusion: "failure", name: "Check" }]).f).check("umarcagel/diablo-app-x", "s");
  ok(failed.state === "failed" && /TEST FAILED: tests\/x/.test(failed.failure ?? ""), "a failed check brings back the failure text");
  ok((await github("t", runs([{ id: 2, head_sha: "s", status: "completed", conclusion: "success", name: "Build Diablo APK" }]).f).check("umarcagel/diablo", "s")).state === "none", "other workflows are not mistaken for the check");

  // Friendly errors
  e = await rejects(github("t", fake([[/GET/, { message: "Bad credentials" }, 401]]).f).whoami());
  ok(/did not accept the token/.test(e!.message), "a bad token gives a plain message");
  e = await rejects(github("t", fake([[/POST/, { message: "name already exists" }, 422], [/GET .*user$/, { login: "umarcagel" }]]).f).createRepo("diablo-app-x", "d"));
  ok(/already exists/.test(e!.message), "an existing repo name gives a plain message");

  // Merge
  t = fake([[/GET .*pulls\?/, []], [/GET .*\/repos\/umarcagel\/diablo$/, { default_branch: "main" }], [/POST .*pulls$/, { number: 7 }], [/PUT .*pulls\/7\/merge/, {}]]);
  gh = github("t", t.f);
  const n = await gh.openPull("umarcagel/diablo", "diablo/x", "T", "B");
  await gh.mergePull("umarcagel/diablo", n);
  ok(n === 7 && t.calls.find((c) => /merge$/.test(c.url))!.body!.merge_method === "squash", "a pull request is opened and squash-merged");
  console.log(bad ? `${bad} failed` : "all passed");
  process.exit(bad ? 1 : 0);
})();
