/** Asks the approved public services (shared/web-skills.ts). Best effort, short timeouts, answers are only shown. */
import { defineLine, geoFrom, hostAllowed, parseWebCmd, urlFor, weatherLine, wikiLine, type Service } from "../shared/web-skills";

async function getJson(url: string): Promise<unknown> {
  if (!hostAllowed(url)) throw new Error("not an approved site");
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const res = await fetch(url, { signal: ctl.signal, headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(String(res.status));
    return await res.json();
  } finally { clearTimeout(timer); }
}

export async function runWeb(service: Service, q: string): Promise<string> {
  try {
    if (service === "weather") {
      const g = urlFor("weather", q); if (!g) return "I can only look up a plain place name.";
      const geo = geoFrom(await getJson(g));
      if (!geo) return `I could not find a place called ${q}.`;
      return weatherLine(geo.name || q, await getJson(urlFor("weather", q, geo)!)) ?? "The weather service gave no answer.";
    }
    const u = urlFor(service, q); if (!u) return "I can only look up one plain word or a short topic.";
    const j = await getJson(u);
    return (service === "wiki" ? wikiLine(j) : defineLine(j)) ?? `I found nothing for ${q}.`;
  } catch { return "I could not reach the internet for that just now."; }
}

/** "weather in Lagos", "look up solar panels on wikipedia", "define resilient". Null for other sentences. */
export async function webReply(text: string): Promise<string | null> {
  const c = parseWebCmd(text);
  return c ? runWeb(c.service, c.q) : null;
}
