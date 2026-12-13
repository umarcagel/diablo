/** Quick answers in the main search: Android settings pages, installed apps and contacts. Pure helpers, unit tested. */
export type SettingsHit = { screen: string; label: string };

const SETTINGS: ReadonlyArray<{ screen: string; label: string; words: string[] }> = [
  { screen: "wifi", label: "Wi-Fi", words: ["wifi", "wi-fi", "wireless", "network", "internet", "hotspot"] },
  { screen: "bluetooth", label: "Bluetooth", words: ["bluetooth", "pair", "headphones", "earbuds"] },
  { screen: "airplane", label: "Airplane mode", words: ["airplane", "aeroplane", "flight"] },
  { screen: "display", label: "Display and brightness", words: ["display", "brightness", "screen", "dark mode", "font", "screen timeout"] },
  { screen: "sound", label: "Sound and volume", words: ["sound", "volume", "ringtone", "vibration", "silent"] },
  { screen: "battery", label: "Battery", words: ["battery", "power saving", "charging"] },
  { screen: "storage", label: "Storage", words: ["storage", "space", "memory"] },
  { screen: "apps", label: "Apps", words: ["apps", "applications", "permissions", "default apps"] },
  { screen: "location", label: "Location", words: ["location", "gps"] },
  { screen: "mobile_data", label: "Mobile data", words: ["mobile data", "data usage", "sim", "cellular"] },
  { screen: "notifications", label: "Notifications", words: ["notifications", "alerts"] },
  { screen: "date", label: "Date and time", words: ["date", "time", "time zone", "clock"] },
  { screen: "language", label: "Language", words: ["language", "keyboard", "input"] },
  { screen: "main", label: "Settings", words: ["settings"] },
];

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

/** Settings pages whose name or keywords start with what was typed (at least 3 letters). */
export function matchSettings(query: string, limit = 3): SettingsHit[] {
  const q = norm(query);
  if (q.length < 3) return [];
  const out: SettingsHit[] = [];
  for (const s of SETTINGS) {
    const names = [norm(s.label), ...s.words.map(norm)];
    if (names.some((n) => n.startsWith(q) || n.split(" ").some((w) => w.startsWith(q)) || (q.length >= 4 && q.startsWith(n) && n.length >= 4))) {
      out.push({ screen: s.screen, label: s.label });
      if (out.length >= limit) break;
    }
  }
  return out;
}

export type PersonHit = { name: string; number: string };

/** Contacts whose name contains every word typed; those with a number only; best (starting with it) first. */
export function matchPeople(contacts: ReadonlyArray<{ name: string; numbers: ReadonlyArray<{ number?: string; n?: string } | string> }>, query: string, limit = 4): PersonHit[] {
  const words = norm(query).split(" ").filter(Boolean);
  if (!words.length || norm(query).length < 2) return [];
  const hits: Array<PersonHit & { rank: number }> = [];
  for (const c of contacts) {
    const name = norm(c.name || "");
    if (!name || !words.every((w) => name.includes(w))) continue;
    const first = c.numbers?.[0];
    const number = typeof first === "string" ? first : (first?.number ?? first?.n ?? "");
    if (!number) continue;
    hits.push({ name: c.name, number, rank: name.startsWith(words[0]) ? 0 : 1 });
  }
  hits.sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name));
  return hits.slice(0, limit).map(({ name, number }) => ({ name, number }));
}
