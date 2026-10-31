import { describe, expect, it } from "vitest";
import { TOOLS, getTool } from "../shared/agent-tools";
import { BASE_TOOLS, SKILLS, allowedToolsFor, skillPrompt } from "../shared/skills";
import { runAgentStep } from "../server/agent/run";
import { executeDeviceTool } from "../lib/device-tools";
import type { KV } from "../lib/storage/store";

const kv = (): KV => {
  const m = new Map<string, string>();
  return { getItem: async (k) => m.get(k) ?? null, setItem: async (k, v) => void m.set(k, v), removeItem: async (k) => void m.delete(k) };
};

describe("skills", () => {
  it("only reference real tools and never contain secrets", () => {
    for (const s of SKILLS) {
      for (const t of s.tools) expect(getTool(t)).toBeTruthy();
      expect(/sk-|api[_ ]?key|password/i.test(s.instructions)).toBe(false);
    }
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length);
  });
  it("allow only the tools of enabled skills plus the harmless base tools", () => {
    expect(allowedToolsFor([]).sort()).toEqual([...BASE_TOOLS].sort());
    const notes = allowedToolsFor(["notes"]);
    expect(notes.includes("add_note")).toBe(true);
    expect(notes.includes("remember")).toBe(false);
    expect(allowedToolsFor(SKILLS.map((s) => s.id)).length).toBe(TOOLS.length);
  });
  it("produce prompt lines only for enabled skills", () => {
    expect(skillPrompt([])).toEqual([]);
    expect(skillPrompt(["android"]).length).toBe(1);
  });
});

describe("skill allowlist enforcement", () => {
  const reply = (body: any) => ({ ok: true, status: 200, headers: { get: () => null }, json: async () => body }) as any;
  it("hides disallowed tools from the model and refuses them if requested anyway", async () => {
    const bodies: any[] = [];
    const queue = [
      reply({ model: "m", choices: [{ message: { content: null, tool_calls: [{ id: "a", type: "function", function: { name: "remember", arguments: '{"fact":"x"}' } }] } }] }),
      reply({ model: "m", choices: [{ message: { content: "Sorry, memory is switched off." } }] }),
    ];
    const f = (async (_u: any, init: any) => { bodies.push(JSON.parse(init.body)); return queue.shift(); }) as typeof fetch;
    const r = await runAgentStep(
      { messages: [{ role: "user", content: "remember I like tea" }], context: { allowedTools: allowedToolsFor(["notes"]) } },
      { apiKey: "k", fetchImpl: f, sleep: async () => {} },
    );
    const offered = bodies[0].tools.map((t: any) => t.function.name);
    expect(offered.includes("add_note")).toBe(true);
    expect(offered.includes("remember")).toBe(false);
    expect(r.type).toBe("final");
    if (r.type === "final") expect(r.trace[0].ok).toBe(false);
  });
  it("is enforced on the phone too", async () => {
    const out = await executeDeviceTool({ id: "c", name: "remember", arguments: '{"fact":"x"}' }, { kv: kv(), confirm: async () => true, allowedTools: allowedToolsFor(["notes"]) });
    expect(out.trace.ok).toBe(false);
  });
});
