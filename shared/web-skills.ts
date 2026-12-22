/**
 * Web skills: a few approved public services Diablo may ask, using only a short plain word typed by the person or written
 * literally in a skill. Nothing private is ever sent, and what comes back is only shown, never run as a command.
 * Pure: building the address and reading the answer are here; the fetching is in lib/web-skills.ts.
 */
export type Service = "weather" | "wiki" | "define";
export const SERVICES: readonly Service[] = ["weather", "wiki", "define"];
/** The only hosts a web skill may ever contact. */
export const WEB_HOSTS: readonly string[] = ["geocoding-api.open-meteo.com", "api.open-meteo.com", "en.wikipedia.org", "api.dictionaryapi.dev"];

/** A query is a short plain word or two. Digits, symbols and long text (which could be private) are refused. */
export const plainQuery = (q: unknown): q is string => typeof q === "string" && /^[A-Za-z][A-Za-z' -]{1,29}$/.test(q.trim());

export function urlFor(service: Service, q: string, geo?: { lat: number; lon: number }): string | null {
  const w = q.trim();
  if (!plainQuery(w)) return null;
  if (service === "weather") return geo
    ? `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat.toFixed(3)}&longitude=${geo.lon.toFixed(3)}&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1`
    : `https://geocoding-api.open-meteo.com/v1/search?count=1&name=${encodeURIComponent(w)}`;
  if (service === "wiki") return `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(w.replace(/ +/g, "_"))}`;
  if (service === "define") return /\s/.test(w) ? null : `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(w.toLowerCase())}`;
  return null;
}
export const hostAllowed = (url: string): boolean => { try { return WEB_HOSTS.includes(new URL(url).hostname); } catch { return false; } };

const CODES: Record<number, string> = { 0: "clear", 1: "mostly clear", 2: "partly cloudy", 3: "cloudy", 45: "foggy", 48: "foggy", 51: "light drizzle", 53: "drizzle", 55: "heavy drizzle", 61: "light rain", 63: "rain", 65: "heavy rain", 71: "light snow", 73: "snow", 75: "heavy snow", 80: "showers", 81: "showers", 82: "heavy showers", 95: "thunderstorms", 96: "thunderstorms", 99: "thunderstorms" };
type J = Record<string, unknown>;
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function geoFrom(json: unknown): { lat: number; lon: number; name: string } | null {
  const r = ((json as J)?.results as J[] | undefined)?.[0];
  const lat = num(r?.latitude), lon = num(r?.longitude);
  return r && lat !== null && lon !== null ? { lat, lon, name: String(r.name ?? "").slice(0, 40) } : null;
}
export function weatherLine(name: string, json: unknown): string | null {
  const j = json as J; const cur = j?.current as J | undefined; const day = j?.daily as J | undefined;
  const t = num(cur?.temperature_2m); if (t === null) return null;
  const hi = num((day?.temperature_2m_max as unknown[] | undefined)?.[0]), lo = num((day?.temperature_2m_min as unknown[] | undefined)?.[0]), rain = num((day?.precipitation_probability_max as unknown[] | undefined)?.[0]);
  const code = num(cur?.weather_code);
  return `${name}: ${Math.round(t)}°C now${code !== null && CODES[code] ? `, ${CODES[code]}` : ""}${hi !== null && lo !== null ? `. Today ${Math.round(lo)} to ${Math.round(hi)}°C` : ""}${rain !== null ? `, ${Math.round(rain)}% chance of rain` : ""}.`;
}
const clip = (s: string, n: number): string => (s.length <= n ? s : `${s.slice(0, n).replace(/\s+\S*$/, "")}…`);
export function wikiLine(json: unknown): string | null {
  const j = json as J; const t = typeof j?.extract === "string" ? j.extract.trim() : "";
  if (!t || j?.type === "disambiguation") return null;
  return `${typeof j.title === "string" ? `${j.title}: ` : ""}${clip(t, 320)}`;
}
export function defineLine(json: unknown): string | null {
  const e = (Array.isArray(json) ? json[0] : null) as J | null;
  const m = (e?.meanings as J[] | undefined)?.[0]; const d = (m?.definitions as J[] | undefined)?.[0];
  return e && typeof d?.definition === "string" ? `${String(e.word ?? "")} (${String(m?.partOfSpeech ?? "word")}): ${clip(d.definition, 240)}` : null;
}

/** "weather in Lagos", "look up solar panels on wikipedia", "define resilient". Null for anything else. */
export type WebCmd = { service: Service; q: string };
export function parseWebCmd(text: string): WebCmd | null {
  const t = String(text ?? "").trim().replace(/[?.!]+$/, "").replace(/\s+/g, " ");
  let m = /^(?:what(?:'s| is) (?:the )?)?weather (?:like )?(?:in|for|at) ([A-Za-z][A-Za-z' -]{1,29})$/i.exec(t) ?? /^how(?:'s| is) the weather in ([A-Za-z][A-Za-z' -]{1,29})$/i.exec(t);
  if (m) return { service: "weather", q: m[1].trim() };
  m = /^(?:look up|search wikipedia for|wiki|wikipedia) ([A-Za-z][A-Za-z' -]{1,29})(?: on wikipedia)?$/i.exec(t) ?? /^(?:tell me about|who is|what is) ([A-Za-z][A-Za-z' -]{1,29}) (?:on|from) wikipedia$/i.exec(t);
  if (m) return { service: "wiki", q: m[1].trim() };
  m = /^(?:define|definition of|what does) ([A-Za-z][A-Za-z'-]{1,29})(?: mean)?$/i.exec(t);
  if (m && !/^(?:this|that|it|my|the)$/i.test(m[1])) return { service: "define", q: m[1].trim() };
  return null;
}
