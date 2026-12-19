'use strict';
// A free AI that runs on this PC (Ollama). It is only a helper: Diablo uses it when no online AI provider can be reached,
// and the phones can use it through the PC. It is small, so it is slower and less clever than the online providers.
const MODEL = 'qwen2.5:1.5b';
const BASE = 'http://127.0.0.1:11434';
const SYSTEM = "You are Diablo, a friendly assistant. Answer clearly and briefly in plain words.";

function createLocal({ fetchImpl, base, model } = {}) {
  const f = fetchImpl || fetch; base = base || BASE; model = model || MODEL;
  const timeout = (ms) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms); return { signal: c.signal, done: () => clearTimeout(t) }; };

  async function status() {
    const t = timeout(2500);
    try {
      const r = await f(base + '/api/tags', { signal: t.signal });
      if (!r.ok) return { running: false, ready: false, models: [] };
      const j = await r.json().catch(() => ({}));
      const models = (j.models || []).map((m) => String(m.name || ''));
      return { running: true, ready: models.some((m) => m === model || m.startsWith(model.split(':')[0] + ':')), models, model };
    } catch (e) { return { running: false, ready: false, models: [] }; } finally { t.done(); }
  }

  /** messages: [{role, content}]. Returns { ok, text, provider } like the online providers. */
  async function ask(messages, system) {
    const st = await status();
    if (!st.running) return { ok: false, error: 'The local AI is not running on this PC.' };
    if (!st.ready) return { ok: false, error: 'The local AI has no model yet.' };
    const msgs = [{ role: 'system', content: system || SYSTEM }].concat((messages || []).filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string').slice(-12).map((m) => ({ role: m.role, content: m.content.slice(0, 4000) })));
    const useModel = st.models.includes(model) ? model : st.models.find((m) => m.startsWith(model.split(':')[0] + ':')) || model;
    const t = timeout(120000);
    try {
      const r = await f(base + '/api/chat', { method: 'POST', signal: t.signal, headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model: useModel, messages: msgs, stream: false, options: { num_predict: 600 } }) });
      const j = await r.json().catch(() => ({}));
      const text = j && j.message && j.message.content;
      return r.ok && text ? { ok: true, text: String(text).trim(), provider: 'Local AI' } : { ok: false, error: (j && j.error) || 'The local AI gave no answer.' };
    } catch (e) { return { ok: false, error: e.name === 'AbortError' ? 'The local AI took too long.' : 'The local AI could not be reached.' }; } finally { t.done(); }
  }

  /** Downloads the model; onProgress(0..100). Resolves { ok }. */
  async function pull(onProgress) {
    try {
      const r = await f(base + '/api/pull', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: model, stream: true }) });
      if (!r.ok || !r.body) return { ok: false, error: 'Could not start the download.' };
      const dec = new TextDecoder(); let buf = ''; let err = '';
      for await (const chunk of r.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
          if (!line) continue;
          try { const j = JSON.parse(line); if (j.error) err = String(j.error); if (j.total && onProgress) onProgress(Math.min(100, Math.round((j.completed || 0) / j.total * 100))); } catch (e) { /* partial line */ }
        }
      }
      return err ? { ok: false, error: err } : { ok: true };
    } catch (e) { return { ok: false, error: 'The download was interrupted. Try again.' }; }
  }
  return { status, ask, pull, model };
}
module.exports = { createLocal, MODEL };
