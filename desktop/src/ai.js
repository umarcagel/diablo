'use strict';
// Chat with the AI providers using the keys the phone handed over. Same order and defaults as the phone app
// (keep in sync with shared/providers.ts and shared/gemini.ts in the main repo).
const ORDER = ['openrouter', 'gemini', 'groq', 'mistral'];
const INFO = {
  openrouter: { name: 'OpenRouter', url: 'https://openrouter.ai/api/v1/chat/completions', model: 'openrouter/free', retired: ['openrouter/auto'] },
  gemini: { name: 'Gemini', model: 'gemini-3.5-flash', native: true },
  groq: { name: 'Groq', url: 'https://api.groq.com/openai/v1/chat/completions', model: 'openai/gpt-oss-120b', fallback: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b'], retired: ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'qwen/qwen3-32b'] },
  mistral: { name: 'Mistral', url: 'https://api.mistral.ai/v1/chat/completions', model: 'mistral-small-latest' },
};
const SYSTEM = "You are Diablo, a friendly assistant on the user's Windows PC. Answer clearly and briefly in plain words.";

function validKeys(list) {
  if (!Array.isArray(list)) return [];
  return list.filter((k) => k && ORDER.includes(k.id) && typeof k.apiKey === 'string' && k.apiKey.length >= 8 && k.apiKey.length <= 300 && !/\s/.test(k.apiKey))
    .map((k) => ({ id: k.id, apiKey: k.apiKey, model: typeof k.model === 'string' ? k.model.slice(0, 80) : '' }))
    .sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}

async function call(f, p, model, messages, signal, system) {
  const info = INFO[p.id];
  if (info.native) {
    const contents = messages.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.content }] }));
    const r = await f(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-goog-api-key': p.apiKey }, body: JSON.stringify({ contents, systemInstruction: { parts: [{ text: (system || SYSTEM) }] } }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, status: r.status, error: (j.error && j.error.message) || 'HTTP ' + r.status };
    const text = (((j.candidates || [])[0] || {}).content || {}).parts;
    const out = Array.isArray(text) ? text.map((x) => x.text || '').join('') : '';
    return out ? { ok: true, text: out } : { ok: false, status: 200, error: 'Empty answer' };
  }
  const r = await f(info.url, { method: 'POST', signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + p.apiKey }, body: JSON.stringify({ model, messages: [{ role: 'system', content: (system || SYSTEM) }, ...messages] }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { ok: false, status: r.status, error: (j.error && (j.error.message || j.error)) || 'HTTP ' + r.status };
  const out = (((j.choices || [])[0] || {}).message || {}).content;
  return out ? { ok: true, text: String(out) } : { ok: false, status: 200, error: 'Empty answer' };
}

/** Tries each provider in turn. messages: [{role:'user'|'assistant', content}]. */
async function askAI(keys, messages, f = fetch, system = '') {
  const list = validKeys(keys);
  if (!list.length) return { ok: false, error: 'No AI keys yet. Get them from your phone first.', nokeys: true };
  const msgs = messages.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim()).slice(-20).map((m) => ({ role: m.role, content: m.content.slice(0, 12000) }));
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return { ok: false, error: 'Nothing to answer.' };
  let last = 'Could not reach any AI service.';
  for (const p of list) {
    const info = INFO[p.id];
    const chosen = p.model && !(info.retired || []).includes(p.model) ? p.model : info.model;
    const models = [chosen, ...(info.fallback || []).filter((m) => m !== chosen)];
    for (const model of models) {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 60000);
      try {
        const r = await call(f, p, model, msgs, ctl.signal, system);
        if (r.ok) return { ok: true, text: r.text, provider: info.name };
        last = `${info.name}: ${r.error}`;
        if (r.status !== 400 && r.status !== 404) break; // wrong model: try the next model; anything else: next provider
      } catch (e) { last = `${info.name}: ${e.name === 'AbortError' ? 'took too long' : e.message}`; break; } finally { clearTimeout(t); }
    }
  }
  return { ok: false, error: last };
}

module.exports = { askAI, validKeys, ORDER };
