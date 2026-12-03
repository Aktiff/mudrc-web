import type { PastResult } from "@/lib/data";

export function normalizeDateKey(date: string): string {
  return date.trim().replace(/\s+/g, "").replace(/\./g, "-");
}

export function quizResultKey(r: Pick<PastResult, "id" | "date">): string {
  if (r.id) return r.id;
  return normalizeDateKey(r.date);
}

export function decodeQuizParam(param: string): string {
  try {
    return decodeURIComponent(param);
  } catch {
    return param;
  }
}

function matchesQuizParam(r: PastResult, key: string): boolean {
  if (r.id === key) return true;
  if (quizResultKey(r) === key) return true;
  if (normalizeDateKey(r.date) === key) return true;
  if (normalizeDateKey(r.date) === normalizeDateKey(key)) return true;
  if (r.date.trim() === key) return true;
  return false;
}

export function findQuizResult(results: PastResult[], param: string): PastResult | undefined {
  const key = decodeQuizParam(param);
  return results.find((r) => matchesQuizParam(r, key));
}

export function findQuizResultIndex(results: PastResult[], param: string): number {
  const key = decodeQuizParam(param);
  return results.findIndex((r) => matchesQuizParam(r, key));
}

function teamsHavePlayers(teams: PastResult["teams"] | undefined): boolean {
  return (teams ?? []).some((team) => Number(team.players) > 0);
}

function playerCountFromTeams(teams: PastResult["teams"] | undefined): number {
  return (teams ?? []).reduce((sum, team) => {
    const n = Number(team.players);
    return sum + (Number.isFinite(n) && n > 0 ? Math.round(n) : 0);
  }, 0);
}

/** Prefer teams with saved player counts; otherwise prefer the newer write (b). */
function pickMergedTeams(a?: PastResult, b?: PastResult): PastResult["teams"] {
  const aTeams = a?.teams;
  const bTeams = b?.teams;
  const aPlayers = teamsHavePlayers(aTeams);
  const bPlayers = teamsHavePlayers(bTeams);
  if (bPlayers && !aPlayers) return bTeams;
  if (aPlayers && !bPlayers) return aTeams;
  if ((bTeams?.length ?? 0) > 0) return bTeams;
  if ((aTeams?.length ?? 0) > 0) return aTeams;
  return undefined;
}

/** Pri merge nikdy nestratime teams detail kvizu; hráči z posledného uloženia majú prednosť. */
export function mergePastResults(local: PastResult[], server: PastResult[]): PastResult[] {
  const map = new Map<string, PastResult>();

  const put = (r: PastResult) => {
    const key = quizResultKey(r);
    const existing = map.get(key);
    if (!existing) {
      map.set(key, r);
      return;
    }
    const teams = pickMergedTeams(existing, r);
    const fromTeams = playerCountFromTeams(teams);
    const playerCount =
      fromTeams > 0
        ? fromTeams
        : r.playerCount ?? existing.playerCount;
    map.set(key, {
      ...existing,
      ...r,
      teams,
      ...(playerCount && playerCount > 0 ? { playerCount } : {}),
      quizType: r.quizType?.trim() || existing.quizType,
    });
  };

  for (const r of server) put(r);
  for (const r of local) put(r);
  return Array.from(map.values());
}
