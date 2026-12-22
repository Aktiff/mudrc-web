import { formatEventDateLabel, type PastResult, type PastResultTeam, type QuizEvent } from "@/lib/data";
import {
  groupRegistrationsByTerm,
  nearestUpcomingNight,
  registrationOnTerm,
} from "@/lib/future-quizzes";
import { findQuizResult, normalizeDateKey, quizResultKey } from "@/lib/quiz-result-key";
import {
  estimatedEntryRevenue,
  parseRegistrationPlayerCount,
  registrationMatchesEvent,
  type RegistrationLike,
} from "@/lib/registration-utils";
import { quizTypeOrDefault } from "@/lib/quiz-type";

export type QuizStatTeam = { teamName: string; players: number };

export type QuizStatRow = {
  key: string;
  slug: string;
  date: string;
  venue: string;
  city: string;
  entryFee: number;
  quizType: string;
  players: number;
  estimated: boolean;
  earned: number;
  /** Teams on the latest saved quiz result (same source as players/earnings). */
  teamCount: number;
  teams: QuizStatTeam[];
};

function hashSeed(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) hash = (hash * 33 + seed.charCodeAt(i)) >>> 0;
  return hash;
}

export function suggestedTeamPlayers(teamName: string, quizSeed: string): number {
  return 3 + (hashSeed(`${quizSeed}|${teamName}`) % 3);
}

export function suggestedQuizPlayers(quizSeed: string): number {
  return 18 + (hashSeed(quizSeed) % 11);
}

function storedTeamPlayers(team: PastResultTeam): number {
  const n = Number(team.players);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

export function quizStatFromResult(event: QuizEvent, result: PastResult): QuizStatRow {
  const key = quizResultKey(result);
  const seed = `${event.slug}|${key}`;
  const detailed = (result.teams ?? []).filter((team) => team.teamName.trim());
  const hasStoredTeamPlayers = detailed.some((team) => storedTeamPlayers(team) > 0);
  const storedTotal =
    typeof result.playerCount === "number" && result.playerCount > 0 ? Math.round(result.playerCount) : 0;

  let players = 0;
  let estimated = false;
  let teams: QuizStatTeam[] = [];

  if (hasStoredTeamPlayers) {
    teams = detailed.map((team) => ({ teamName: team.teamName, players: storedTeamPlayers(team) }));
    players = teams.reduce((sum, team) => sum + team.players, 0);
  } else if (storedTotal > 0) {
    // Saved total on the result wins even when team rows exist without per-team players.
    players = storedTotal;
    teams = detailed.map((team) => ({ teamName: team.teamName, players: 0 }));
  } else if (detailed.length > 0) {
    estimated = true;
    teams = detailed.map((team) => ({
      teamName: team.teamName,
      players: suggestedTeamPlayers(team.teamName, seed),
    }));
    players = teams.reduce((sum, team) => sum + team.players, 0);
  } else {
    estimated = true;
    players = suggestedQuizPlayers(seed);
  }

  return {
    key,
    slug: event.slug,
    date: result.date,
    venue: event.venue,
    city: event.city,
    entryFee: Number(event.entryFee) || 0,
    quizType: quizTypeOrDefault(result.quizType),
    players,
    estimated,
    earned: estimatedEntryRevenue(event.entryFee, players),
    teamCount: detailed.length,
    teams,
  };
}

export type EventHeadcountTotals = {
  teams: number;
  players: number;
  earned: number;
  /** At least one past result contributed. */
  fromResults: boolean;
  /** At least one registration term without a result contributed. */
  fromRegistrations: boolean;
};

/**
 * Owner-facing venue/dashboard headcounts: prefer the latest saved quiz result
 * for each date; fall back to registrations only when no result exists yet.
 */
export function eventHeadcountTotals(
  event: QuizEvent,
  registrations: RegistrationLike[]
): EventHeadcountTotals {
  const eventRegs = registrations.filter((reg) =>
    registrationMatchesEvent(reg, event.slug, event.venue)
  );
  const groups = groupRegistrationsByTerm(eventRegs, event);
  const results = event.pastResults ?? [];
  const covered = new Set<string>();

  let teams = 0;
  let players = 0;
  let earned = 0;
  let fromResults = false;
  let fromRegistrations = false;

  for (const result of results) {
    covered.add(quizResultKey(result));
    covered.add(normalizeDateKey(result.date));
    fromResults = true;

    const stat = quizStatFromResult(event, result);
    const resultTeams =
      (result.teams?.length ?? 0) > 0 ? result.teams!.length : stat.teams.length;
    teams += resultTeams;
    if (!stat.estimated) {
      players += stat.players;
      earned += stat.earned;
    }
  }

  for (const group of groups) {
    if (group.registrations.length === 0) continue;
    if (findQuizResult(results, group.date)) continue;
    if (covered.has(normalizeDateKey(group.date))) continue;

    fromRegistrations = true;
    let groupPlayers = 0;
    for (const reg of group.registrations) {
      groupPlayers += parseRegistrationPlayerCount(reg.players);
    }
    teams += group.registrations.length;
    players += groupPlayers;
    earned += estimatedEntryRevenue(event.entryFee, groupPlayers);
  }

  return { teams, players, earned, fromResults, fromRegistrations };
}

export type NextQuizRegistrationEstimate = {
  teams: number;
  players: number;
  earned: number;
  /** SK date of the nearest upcoming night, or null when none. */
  date: string | null;
  /** Label like "04.12.2026 · Všeobecný kvíz", or null when none. */
  title: string | null;
};

/**
 * Udalosti / dashboard venue cards: estimated income from current registrations
 * for the nearest upcoming quiz night only (not lifetime pastResults totals).
 */
export function nextQuizRegistrationEstimate(
  event: QuizEvent,
  registrations: RegistrationLike[]
): NextQuizRegistrationEstimate {
  const night = nearestUpcomingNight(event);
  if (!night) {
    return { teams: 0, players: 0, earned: 0, date: null, title: null };
  }

  const eventRegs = registrations.filter((reg) =>
    registrationMatchesEvent(reg, event.slug, event.venue)
  );

  let teams = 0;
  let players = 0;
  for (const reg of eventRegs) {
    if (!registrationOnTerm(reg, night.date, event.date)) continue;
    teams += 1;
    players += parseRegistrationPlayerCount(reg.players);
  }

  return {
    teams,
    players,
    earned: estimatedEntryRevenue(event.entryFee, players),
    date: night.date,
    title: `${formatEventDateLabel(night.date)} · ${quizTypeOrDefault(night.quizType)}`,
  };
}
