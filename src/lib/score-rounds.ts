export const DEFAULT_SCORE_ROUNDS = 4;
export const SCORE_ROUND_CHOICES = [1, 2, 3, 4, 5, 6, 7, 8] as const;

/** Počet kôl pri zápise výsledku. Neplatná hodnota ostane pri predvolených 4. */
export function scoreRoundCount(value: unknown, fallback = DEFAULT_SCORE_ROUNDS): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  const rounded = Math.round(parsed);
  if (rounded < 1) return fallback;
  return rounded;
}

export function resizeRoundScores(scores: number[] | undefined, rounds: number): number[] {
  const count = scoreRoundCount(rounds);
  return Array.from({ length: count }, (_, index) => Number(scores?.[index]) || 0);
}

export function savedRoundCount(teams: { rounds?: number[] }[] | undefined, fallback: number): number {
  const lengths = (teams ?? []).map((team) => team.rounds?.length ?? 0);
  const longest = lengths.length ? Math.max(...lengths) : 0;
  return longest > 0 ? longest : scoreRoundCount(fallback);
}

export function scoreRoundChoices(current: number): number[] {
  const count = scoreRoundCount(current);
  if ((SCORE_ROUND_CHOICES as readonly number[]).includes(count)) return [...SCORE_ROUND_CHOICES];
  return [...SCORE_ROUND_CHOICES, count].sort((a, b) => a - b);
}

export function scoreRoundLabel(count: number): string {
  if (count === 1) return "1 kolo";
  if (count >= 2 && count <= 4) return `${count} kolá`;
  return `${count} kôl`;
}
