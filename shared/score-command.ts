/** "my score", "how smart are you": the question about Diablo's score (kept apart so routes.ts and score.ts do not import each other). */
export const isScoreCommand = (text: string): boolean => {
  const t = String(text ?? "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();
  return t.length <= 60 && /^(?:please )?(?:show |tell me |give me |what is |whats |check )?(?:my |your |the )?(?:diablo )?(?:score|scores|test score|self test score|how smart are you|how smart is diablo|how well are you doing|progress report)(?: over time| so far| now| today)?$/.test(t);
};
