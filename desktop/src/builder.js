'use strict';
// Diablo Builder on the PC. The brain is the same compiled engine the phone uses (src/core/, made from shared/builder-engine.ts);
// this file only plugs in the PC's storage, its AI keys and its activity log.
const fs = require('fs');
const path = require('path');
const { createBuilder } = require('./core/builder-engine');

// Same providers, order and defaults as the phone's Builder (OpenRouter with the chosen model first).
const CODE = {
  openrouter: { name: 'OpenRouter', chatUrl: 'https://openrouter.ai/api/v1/chat/completions', defaultModel: 'openrouter/free' },
  groq: { name: 'Groq', chatUrl: 'https://api.groq.com/openai/v1/chat/completions', defaultModel: 'openai/gpt-oss-120b' },
  mistral: { name: 'Mistral', chatUrl: 'https://api.mistral.ai/v1/chat/completions', defaultModel: 'mistral-small-latest' },
};
const ORDER = ['openrouter', 'groq', 'mistral'];

/** @param o { config, file, log(summary, ok), fetchFn } config.getAi() gives the keys; the token is locked to the Windows account like them. */
function createPcBuilder(o) {
  const f = o.fetchFn || fetch;
  const engine = createBuilder({
    fetch: f,
    getToken: async () => { const t = o.config.data.ghToken; if (!t) return null; try { return o.config.unprotect(t) || null; } catch (e) { return null; } },
    setToken: async (t) => { o.config.set('ghToken', o.config.protect(t)); },
    deleteToken: async () => { o.config.set('ghToken', ''); },
    loadRaw: async () => { try { return fs.readFileSync(o.file, 'utf8'); } catch (e) { return null; } },
    saveRaw: async (s) => { fs.mkdirSync(path.dirname(o.file), { recursive: true }); const tmp = o.file + '.tmp'; fs.writeFileSync(tmp, s); fs.renameSync(tmp, o.file); },
    providers: async () => {
      const have = o.config.getAi();
      return ORDER.map((id) => { const k = have.find((x) => x.id === id); return k && k.apiKey ? { id, name: CODE[id].name, chatUrl: CODE[id].chatUrl, apiKey: k.apiKey, defaultModel: CODE[id].defaultModel } : null; }).filter(Boolean);
    },
    log: (s, ok) => { try { o.log('Builder: ' + s, ok !== false); } catch (e) { /* logging never breaks the builder */ } },
  });
  return engine;
}

module.exports = { createPcBuilder, ORDER };
