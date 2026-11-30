/** How much work Diablo may do for one request. More steps means it can finish longer jobs, but takes longer and uses more of your free limits. */
export type EffortId = "low" | "medium" | "high" | "extra" | "max";

export const EFFORTS: { id: EffortId; label: string; steps: number; hint: string; recommended?: boolean; heavy?: boolean }[] = [
  { id: "low", label: "Low", steps: 6, hint: "Quick answers and single actions." },
  { id: "medium", label: "Medium", steps: 15, hint: "Most everyday jobs, a few actions in a row.", recommended: true },
  { id: "high", label: "High", steps: 30, hint: "Longer jobs: several files, searches and notes in one go." },
  { id: "extra", label: "Extra", steps: 60, hint: "Big clean-ups and research across many pages." },
  { id: "max", label: "Max", steps: 120, hint: "Never stops early. Can use a lot of your limits.", heavy: true },
];

export const DEFAULT_EFFORT: EffortId = "medium";

export const isEffort = (v: unknown): v is EffortId => EFFORTS.some((e) => e.id === v);

export function effortSteps(id: EffortId | undefined): number {
  return (EFFORTS.find((e) => e.id === id) ?? EFFORTS[1]).steps;
}

/** How many model calls one request may use: the effort level, or the browser task limit if that is higher while browsing. */
export function turnSteps(effort: EffortId | undefined, browsing: boolean, browserCap: number): number {
  return Math.max(effortSteps(effort), browsing ? browserCap : 0);
}
