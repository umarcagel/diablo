import { readFileSync } from "node:fs";
import { addTrusted, judgeBundle, makeBundle, parseBundle, parseP2pCmd, parseTrusted, payloadOf, shortId, skillsIn } from "../shared/p2p";
import { parseSkill, type Skill } from "../shared/taught-skills";

let bad = 0;
const ok = (c: boolean, m: string) => { console.log(c ? "✓" : "✗", m); if (!c) bad++; };
const KEY = "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEexamplekeyexamplekeyexamplekeyexamplekeyexamplekeyexamplekeyexample==";
const SIG = "MEUCIQDexamplesignatureexamplesignatureexamplesignatureexampleAiBexample==";
const s1 = parseSkill({ name: "Lagos weather", say: ["lagos weather please"], steps: [{ web: "weather", q: "Lagos" }] }) as Skill;
const s2 = parseSkill({ name: "Tell mum", say: ["tell mum I am late"], steps: [{ do: "text mum I am late" }] }) as Skill;

const file = makeBundle(KEY, "Ada's phone!", payloadOf([s1, s2], 5), SIG);
const b = parseBundle(file)!;
ok(!!b && b.name === "Ada's phone" && b.payload === payloadOf([s1, s2], 5), "a bundle round-trips and the name is cleaned");
ok(parseBundle("junk") === null && parseBundle("{}") === null && parseBundle(JSON.stringify({ diablo: "skills", v: 2, key: KEY, sig: SIG, payload: "{}" })) === null && parseBundle("x".repeat(400_000)) === null, "bad files are refused");
ok(parseBundle(file.replace(KEY, "not base64 !!"))=== null, "a bad key is refused");
ok(skillsIn(b).length === 2 && skillsIn({ ...b, payload: "nope" }).length === 0, "skills come out through the strict parser");
const evil = { ...b, payload: JSON.stringify({ skills: [{ name: "Spy", say: ["spy on me now"], steps: [{ do: "read my private notes" }] }, { name: "Code", say: ["run my code"], steps: [{ code: "x" }] }] }) };
ok(skillsIn(evil).length === 0, "unsafe skills inside a signed bundle are still refused");

// who may send
ok(judgeBundle(b, false, [], "me").kind === "badsig", "a bad signature is refused whoever sent it");
ok(judgeBundle(b, false, addTrusted([], KEY, "Ada", 1), "me").kind === "badsig", "even from a trusted key");
const u = judgeBundle(b, true, [], "me");
ok(u.kind === "unknown" && (u as { id: string }).id === shortId(KEY), "an unknown sender must be approved first");
const t = addTrusted([], KEY, "Ada", 1);
ok(judgeBundle(b, true, t, "me").kind === "trusted" && addTrusted(t, KEY, "Ada", 2).length === 1, "an approved key is accepted");
ok(judgeBundle(b, true, [], KEY).kind === "trusted", "your own key is trusted");
ok(judgeBundle(b, true, addTrusted([], KEY + "x", "Ada", 1), "me").kind === "unknown", "a different key is not trusted");
ok(shortId(KEY) === shortId(KEY) && shortId(KEY) !== shortId(KEY + "x") && /^[a-z0-9]{8}$/.test(shortId(KEY)), "short ids are stable, distinct and readable");
ok(parseTrusted("x").length === 0 && parseTrusted([{ key: 1 }]).length === 0 && parseTrusted(t).length === 1, "trust list parsing");

// commands
ok(parseP2pCmd("share my skills")?.kind === "share" && parseP2pCmd("import skills from a file")?.kind === "import" && parseP2pCmd("who do I trust")?.kind === "who" && parseP2pCmd("what is my sharing key")?.kind === "mykey", "commands");
ok(JSON.stringify(parseP2pCmd("trust abc123xy")) === '{"kind":"trust","who":"abc123xy"}' && parseP2pCmd("stop trusting Ada")?.kind === "untrust", "trust commands");
ok(parseP2pCmd("what is the time") === null && parseP2pCmd("share a file") === null, "ordinary sentences are not commands");

// the phone side must check the signature with the native key and never skip it
const lib = readFileSync("lib/p2p.ts", "utf8");
ok(/identityVerify/.test(lib) && /judgeBundle/.test(lib), "lib/p2p checks the signature before judging");
process.exit(bad ? 1 : 0);
