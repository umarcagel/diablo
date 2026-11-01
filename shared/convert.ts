/** Unit conversion and date arithmetic that work with no internet. Pure functions. */

type Unit = { name: string; factor: number };
type Family = Record<string, Unit>;

const LENGTH: Family = {
  mm: { name: "millimetres", factor: 0.001 }, cm: { name: "centimetres", factor: 0.01 }, m: { name: "metres", factor: 1 },
  km: { name: "kilometres", factor: 1000 }, in: { name: "inches", factor: 0.0254 }, ft: { name: "feet", factor: 0.3048 },
  yd: { name: "yards", factor: 0.9144 }, mi: { name: "miles", factor: 1609.344 },
};
const MASS: Family = {
  mg: { name: "milligrams", factor: 0.000001 }, g: { name: "grams", factor: 0.001 }, kg: { name: "kilograms", factor: 1 },
  oz: { name: "ounces", factor: 0.028349523125 }, lb: { name: "pounds", factor: 0.45359237 }, t: { name: "tonnes", factor: 1000 },
};
const VOLUME: Family = {
  ml: { name: "millilitres", factor: 0.001 }, l: { name: "litres", factor: 1 }, tsp: { name: "teaspoons", factor: 0.00492892 },
  tbsp: { name: "tablespoons", factor: 0.0147868 }, cup: { name: "cups", factor: 0.236588 }, pt: { name: "pints", factor: 0.473176 },
  gal: { name: "gallons", factor: 3.78541 }, floz: { name: "fluid ounces", factor: 0.0295735 },
};
const SPEED: Family = {
  mps: { name: "metres per second", factor: 1 }, kmh: { name: "kilometres per hour", factor: 1 / 3.6 }, mph: { name: "miles per hour", factor: 0.44704 },
};
const FAMILIES: Family[] = [LENGTH, MASS, VOLUME, SPEED];

const ALIAS: Record<string, string> = {
  millimeter: "mm", millimeters: "mm", millimetre: "mm", millimetres: "mm", centimeter: "cm", centimeters: "cm", centimetre: "cm", centimetres: "cm",
  meter: "m", meters: "m", metre: "m", metres: "m", kilometer: "km", kilometers: "km", kilometre: "km", kilometres: "km", kms: "km",
  inch: "in", inches: "in", foot: "ft", feet: "ft", yard: "yd", yards: "yd", mile: "mi", miles: "mi",
  milligram: "mg", milligrams: "mg", gram: "g", grams: "g", kilogram: "kg", kilograms: "kg", kilo: "kg", kilos: "kg", kgs: "kg",
  ounce: "oz", ounces: "oz", pound: "lb", pounds: "lb", lbs: "lb", tonne: "t", tonnes: "t", ton: "t", tons: "t",
  milliliter: "ml", milliliters: "ml", millilitre: "ml", millilitres: "ml", liter: "l", liters: "l", litre: "l", litres: "l",
  teaspoon: "tsp", teaspoons: "tsp", tablespoon: "tbsp", tablespoons: "tbsp", cups: "cup", pint: "pt", pints: "pt", gallon: "gal", gallons: "gal",
  "fluid ounce": "floz", "fluid ounces": "floz",
  "metres per second": "mps", "meters per second": "mps", "km/h": "kmh", kph: "kmh", "kilometres per hour": "kmh", "kilometers per hour": "kmh",
  "miles per hour": "mph",
  celsius: "c", centigrade: "c", fahrenheit: "f", kelvin: "k", "°c": "c", "°f": "f",
};

export const UNIT_WORD = Object.keys(ALIAS).concat(Object.keys({ ...LENGTH, ...MASS, ...VOLUME, ...SPEED }), ["c", "f", "k"]).sort((a, b) => b.length - a.length);

function canon(u: string): string {
  const k = u.toLowerCase().trim().replace(/\.$/, "");
  return ALIAS[k] ?? k;
}

function fmt(n: number): string {
  if (Math.abs(n) >= 1000) return n.toLocaleString("en-US", { maximumFractionDigits: 1 });
  const r = Math.round(n * 1000) / 1000;
  return String(r);
}

export function convertUnits(value: number, fromRaw: string, toRaw: string): string | null {
  const from = canon(fromRaw);
  const to = canon(toRaw);
  const temp = ["c", "f", "k"];
  if (temp.includes(from) && temp.includes(to)) {
    const c = from === "c" ? value : from === "f" ? ((value - 32) * 5) / 9 : value - 273.15;
    const out = to === "c" ? c : to === "f" ? (c * 9) / 5 + 32 : c + 273.15;
    const label = { c: "°C", f: "°F", k: "K" } as const;
    return `${fmt(value)} ${label[from as "c"]} is ${fmt(out)} ${label[to as "c"]}.`;
  }
  for (const fam of FAMILIES) {
    if (fam[from] && fam[to]) {
      const out = (value * fam[from].factor) / fam[to].factor;
      return `${fmt(value)} ${fam[from].name} is ${fmt(out)} ${fam[to].name}.`;
    }
  }
  return null;
}

// ---- dates -----------------------------------------------------------------

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const DAYS = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const DAY_MS = 86_400_000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const dayName = (d: Date) => `${DAYS[d.getDay()][0].toUpperCase()}${DAYS[d.getDay()].slice(1)}`;
const pretty = (d: Date) => `${dayName(d)}, ${MONTHS[d.getMonth()][0].toUpperCase()}${MONTHS[d.getMonth()].slice(1)} ${d.getDate()}, ${d.getFullYear()}`;

/** "25 december", "december 25", "christmas", "friday", "tomorrow". Returns the next such day (today counts). */
export function parseTargetDay(text: string, now: Date): Date | null {
  const t = text.toLowerCase().trim().replace(/(\d)(st|nd|rd|th)\b/g, "$1");
  const today = startOfDay(now);
  if (t === "today") return today;
  if (t === "tomorrow") return new Date(today.getTime() + DAY_MS);
  const named: Record<string, [number, number]> = { christmas: [11, 25], "christmas day": [11, 25], "new year": [0, 1], "new years day": [0, 1], "new year's day": [0, 1], "new year's eve": [11, 31], valentines: [1, 14], "valentine's day": [1, 14] };
  const pick = (month: number, day: number) => {
    let d = new Date(now.getFullYear(), month, day);
    if (d.getTime() < today.getTime()) d = new Date(now.getFullYear() + 1, month, day);
    return d.getMonth() === month ? d : null;
  };
  if (named[t]) return pick(...named[t]);
  let m = /^(\d{1,2})\s+(?:of\s+)?([a-z]+)$/.exec(t);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m![2].slice(0, 3)) && x.startsWith(m![2].slice(0, Math.max(3, m![2].length))));
    return mi >= 0 ? pick(mi, Number(m[1])) : null;
  }
  m = /^([a-z]+)\s+(\d{1,2})$/.exec(t);
  if (m) {
    const mi = MONTHS.findIndex((x) => x.startsWith(m![1].slice(0, 3)) && x.startsWith(m![1]));
    return mi >= 0 ? pick(mi, Number(m[2])) : null;
  }
  m = /^(?:next |this |on )?([a-z]+)$/.exec(t);
  if (m) {
    const di = DAYS.findIndex((x) => x === m![1]);
    if (di >= 0) {
      let diff = (di - today.getDay() + 7) % 7;
      if (diff === 0 && /^next /.test(t)) diff = 7;
      return new Date(today.getTime() + diff * DAY_MS);
    }
  }
  return null;
}

export function daysUntil(target: string, now: Date): string | null {
  const d = parseTargetDay(target, now);
  if (!d) return null;
  const n = Math.round((d.getTime() - startOfDay(now).getTime()) / DAY_MS);
  if (n === 0) return `That's today, ${pretty(d)}.`;
  if (n === 1) return `That's tomorrow, ${pretty(d)}.`;
  return `${n} days until ${pretty(d)}.`;
}

export function dayInFuture(n: number, unit: "day" | "week", now: Date): string {
  const days = unit === "week" ? n * 7 : n;
  const d = new Date(startOfDay(now).getTime() + days * DAY_MS);
  return `In ${n} ${unit}${n === 1 ? "" : "s"} it will be ${pretty(d)}.`;
}

export function whatDayIs(target: string, now: Date): string | null {
  const d = parseTargetDay(target, now);
  return d ? `${pretty(d)}.` : null;
}
