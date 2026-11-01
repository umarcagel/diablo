/** Decide which providers can read the attached files, and convert PDFs to text when a provider can't read them directly. */
import { AgentError } from "../server/agent/run";
import { ATTACH_LIMITS, hasKind, type Attachment } from "../shared/attachments";
import type { WireMessage } from "../shared/agent-tools";
import type { ProviderId } from "../shared/providers";

export const lastAttachments = (messages: WireMessage[]): Attachment[] => {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === "user") return m.attachments ?? [];
  }
  return [];
};

/** Providers (from `ids`) able to handle the attachments, in the same order. */
export function filterForAttachments(ids: ProviderId[], atts: Attachment[]): ProviderId[] {
  if (atts.length === 0) return ids;
  let out = ids;
  if (hasKind(atts, "image")) out = out.filter((id) => id === "gemini" || id === "mistral" || id === "openrouter");
  if (hasKind(atts, "pdf")) {
    const canOcr = ids.includes("mistral");
    out = out.filter((id) => id === "gemini" || canOcr);
  }
  return out;
}

export function noProviderMessage(atts: Attachment[]): string {
  if (hasKind(atts, "pdf")) {
    return "To read a PDF I need a Gemini key, or a Mistral key (Mistral turns the PDF into text first). Add one in Menu > AI providers.";
  }
  return "To look at a picture I need a Gemini, Mistral or OpenRouter key. Groq can't read images. Add one in Menu > AI providers.";
}

export async function mistralOcr(
  apiKey: string,
  base64: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60_000);
  try {
    const res = await fetchImpl("https://api.mistral.ai/v1/ocr", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "mistral-ocr-latest",
        document: { type: "document_url", document_url: `data:application/pdf;base64,${base64}` },
      }),
      signal: controller.signal,
    });
    const raw = await res.text().catch(() => "");
    if (!res.ok) {
      let msg = raw.slice(0, 300);
      try {
        msg = (JSON.parse(raw) as { message?: string; error?: { message?: string } }).message ?? msg;
      } catch {
        /* keep raw */
      }
      throw new AgentError(res.status === 429 ? "RATE_LIMITED" : "PROVIDER_ERROR", `Mistral couldn't read the PDF (HTTP ${res.status}): ${msg}`, res.status);
    }
    const data = JSON.parse(raw) as { pages?: Array<{ markdown?: string }> };
    const text = (data.pages ?? []).map((p) => p.markdown ?? "").join("\n\n").trim();
    if (!text) throw new AgentError("EMPTY", "The PDF had no readable text.");
    return text.slice(0, ATTACH_LIMITS.maxTextChars);
  } catch (e) {
    if (e instanceof AgentError) throw e;
    throw new AgentError("PROVIDER_ERROR", "Couldn't reach Mistral to read the PDF. Check the connection.");
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Messages ready for one provider. Gemini reads PDFs itself; the others get the PDF as text
 * (read once by Mistral OCR and cached in `cache`).
 */
export async function prepareMessages(
  messages: WireMessage[],
  provider: ProviderId,
  mistralKey: string | undefined,
  cache: Map<string, string>,
  fetchImpl?: typeof fetch,
): Promise<WireMessage[]> {
  const atts = lastAttachments(messages);
  if (!hasKind(atts, "pdf") || provider === "gemini") return messages;
  const converted: Attachment[] = [];
  for (const a of atts) {
    if (a.kind !== "pdf" || !a.data) {
      converted.push(a);
      continue;
    }
    if (!mistralKey) throw new AgentError("PROVIDER_ERROR", "A Mistral key is needed to read PDFs with this provider.");
    let text = cache.get(a.name + a.data.length);
    if (!text) {
      text = await mistralOcr(mistralKey, a.data, fetchImpl);
      cache.set(a.name + a.data.length, text);
    }
    converted.push({ kind: "text", name: a.name, mime: "text/markdown", text });
  }
  let idx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role === "user") {
      idx = i;
      break;
    }
  }
  return messages.map((m, i) => (i === idx && m.role === "user" ? { ...m, attachments: converted } : m));
}
