/**
 * One plain question to an AI, with a choice of provider and model. Used by the hard-problem test, "think hard" and the second opinion.
 * It touches nothing outside `Env`, so the same code is tested in Node and runs on the phone.
 */
export type AskProvider = { id: string; name: string; chatUrl: string; apiKey: string; model: string; native?: "gemini" };
export type AskFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;
export type AskEnv = { fetch: AskFetch; providers(): Promise<AskProvider[]> };
export type AskOpts = { system?: string; provider?: string; /** use any provider except this one */ not?: string; model?: string; temperature?: number; maxTokens?: number; timeoutMs?: number };
export type Asked = { text: string; provider: string; name: string };

export function createAsker(env: AskEnv) {
  /** Which providers are set up, in the order they would be tried. */
  async function available(): Promise<AskProvider[]> { return env.providers(); }

  async function one(p: AskProvider, prompt: string, o: AskOpts): Promise<string> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), o.timeoutMs ?? 120_000);
    try {
      const temperature = o.temperature ?? 0.2;
      const maxTokens = o.maxTokens ?? 4000;
      let req: { headers: Record<string, string>; body: string };
      if (p.native === "gemini") {
        req = {
          headers: { "x-goog-api-key": p.apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            ...(o.system ? { systemInstruction: { parts: [{ text: o.system }] } } : {}),
            generationConfig: { temperature, maxOutputTokens: maxTokens },
          }),
        };
      } else {
        const messages = [...(o.system ? [{ role: "system", content: o.system }] : []), { role: "user", content: prompt }];
        req = {
          headers: { Authorization: `Bearer ${p.apiKey}`, "Content-Type": "application/json", ...(p.id === "openrouter" ? { "HTTP-Referer": "https://diablo.local", "X-Title": "Diablo" } : {}) },
          body: JSON.stringify({ model: o.model ?? p.model, messages, max_tokens: maxTokens, temperature }),
        };
      }
      const r = await env.fetch(p.chatUrl, { method: "POST", ...req, signal: ctl.signal });
      const data = (await r.json().catch(() => null)) as any;
      if (!r.ok) throw new Error(`${p.name}: ${r.status === 429 ? "rate limit" : r.status === 402 ? "no credit left" : r.status === 401 ? "key rejected" : `error ${r.status}`}`);
      const text: string | undefined = p.native === "gemini"
        ? (data?.candidates?.[0]?.content?.parts ?? []).map((x: { text?: string }) => x.text ?? "").join("")
        : data?.choices?.[0]?.message?.content;
      if (!text || !text.trim()) throw new Error(`${p.name}: empty answer`);
      return text;
    } finally { clearTimeout(timer); }
  }

  /** Asks the wanted provider (or the first that works). Throws a plain sentence when none can answer. */
  async function ask(prompt: string, o: AskOpts = {}): Promise<Asked> {
    const all = await env.providers();
    let list = o.provider ? all.filter((p) => p.id === o.provider) : all.filter((p) => p.id !== o.not);
    if (!list.length) list = all.filter((p) => p.id !== o.not);
    const why: string[] = [];
    for (const p of list) {
      try { return { text: await one(p, prompt, o), provider: p.id, name: p.name }; }
      catch (e) { why.push(e instanceof Error && e.name === "AbortError" ? `${p.name}: took too long` : e instanceof Error ? e.message : `${p.name}: not reachable`); }
    }
    throw new Error(why.length ? `The AI could not answer. ${why.join("; ")}.` : "Add an AI key first (Menu > AI providers).");
  }
  return { ask, available };
}
export type Asker = ReturnType<typeof createAsker>["ask"];
