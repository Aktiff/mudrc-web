import { teamKey } from "@/lib/poll";
import type { StoredQuizRule } from "@/lib/quiz-rules";

export type QuizEvent = {
  slug: string;
  venue: string;
  city: string;
  address: string;
  regionSlug?: string;
  date: string;
  time: string;
  entryFee: number;
  /**
   * Prepaid fee tiers (payment-time pricing). Prefer these over entryFee for pay flow.
   * Defaults when omitted: early = entryFee||4, late = early+1, walkUp = early+2.
   */
  earlyFee?: number;
  lateFee?: number;
  walkUpFee?: number;
  /** Hours before start for early fee (default 24). */
  earlyWindowHours?: number;
  /** Minutes before start when online register/pay locks (default 10). */
  onlineLockMinutes?: number;
  /** Typ aktuálneho kvízu v podniku, napr. Hudobný kvíz. História má typ na každom výsledku. */
  quizType?: string;
  /** true = ďalší bežný termín o týždeň. Inak každý druhý týždeň. */
  weeklyQuiz?: boolean;
  /**
   * @deprecated Retired — special/next quiz terms are no longer published.
   * Cleared by migrate-retire-future-quizzes; kept optional for one-time migration only.
   */
  futureQuizzes?: FutureQuiz[];
  /**
   * Private admin-only note for the venue (e.g. “filmový kvíz 15.1”).
   * Never shown on the public site and never creates a registrable term.
   */
  adminNote?: string;
  /** Telefón majiteľa podniku na WhatsApp. Súkromné: vidí ho len majiteľ webu, nie moderátor ani verejný web. */
  ownerPhone?: string;
  /** Tematický kvíz má nad bežnými pravidlami vlastné špeciálne pravidlá. */
  thematic?: boolean;
  specialRules?: StoredQuizRule[];
  maxPlayers: number;
  minPlayers: number;
  rounds: number;
  questions: number;
  durationMinutes: number;
  active: boolean;
  leagueActive?: boolean;
  /** false = podnik plný, registrácia na webe vypnutá */
  registrationOpen?: boolean;
  /**
   * Externý / prázdny kvíz: na mudrc.sk sa zobrazí v zozname, ale CTA vedie na tento URL.
   * Bez mudrc registrácie tímu a bez predplatného.
   */
  externalUrl?: string;
  /** Propagačný checklist viazaný na dátum tejto udalosti. */
  promoChecklist?: EventPromoChecklist;
  imageUrl?: string;
  rules?: StoredQuizRule[];
  leagueTable: LeagueEntry[];
  pastResults: PastResult[];
};
export type FutureQuiz = {
  id: string;
  date: string;
  time: string;
  quizType: string;
  registrationOpen?: boolean;
  /** Špeciálne pravidlá len tohto termínu. Najbližší kvíz ich neukáže. */
  specialRules?: StoredQuizRule[];
  /** Vlastné bežné pravidlá tohto termínu. Prázdne pole znamená, že sa nemajú dediť z podniku. */
  rules?: StoredQuizRule[];
};

export type EventPromoChecklist = {
  date: string;
  flyerSent: boolean;
  groupPosted: boolean;
  groupsShared: boolean;
};

export function promoChecksForEvent(event: { date: string; promoChecklist?: EventPromoChecklist }): EventPromoChecklist {
  const stored = event.promoChecklist;
  if (!stored || stored.date !== event.date) {
    return { date: event.date, flyerSent: false, groupPosted: false, groupsShared: false };
  }
  return {
    date: event.date,
    flyerSent: stored.flyerSent === true,
    groupPosted: stored.groupPosted === true,
    groupsShared: stored.groupsShared === true,
  };
}

export type LeagueEntry = { rank: number; teamName: string; points: number; quizzesPlayed: number };
export type PastResultTeam = {
  teamName: string;
  rounds: number[];
  total: number;
  ligaPoints: number;
  /** Počet hráčov v tíme na tomto kvíze. */
  players?: number;
  /** Iné tímy, ktorých hráč sedel s týmto tímom. Do výsledkov sa nezapočítajú, ale kvíz už nesmú dostať znova. */
  guestTeams?: string[];
};
export type PastResult = {
  id: string;
  date: string;
  winnerTeam: string;
  points: number;
  teams?: PastResultTeam[];
  /** Súčet hráčov, keď nie je rozpísaný po tímoch. */
  playerCount?: number;
  /** Typ tohto odohraného kvízu. Prázdne znamená všeobecný kvíz. */
  quizType?: string;
  /** Detailný kvíz už započítaný v leagueTable (aby sa pri obnove / prepočte nezdvojil). */
  leagueSynced?: boolean;
  /** Odkaz na hotový kvíz z knižnice (recyklácia otázok). */
  libraryQuizId?: string;
  /** Kto uložil výsledkovú tabuľku (owner / moderátor). */
  savedBy?: string;
  /** ISO čas uloženia výsledkovej tabuľky. */
  savedAt?: string;
};

import eventsData from "@/data/events.json";
import { quizResultKey } from "@/lib/quiz-result-key";

export const events: QuizEvent[] = eventsData.events as QuizEvent[];

export function getEventBySlug(slug: string): QuizEvent | undefined {
  return events.find((e) => e.slug === slug);
}

export function formatDuration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (m === 0) return `${h} hod.`;
  return `${h} hod. ${m} min.`;
}

const SK_WEEKDAYS = ["nedeľa", "pondelok", "utorok", "streda", "štvrtok", "piatok", "sobota"] as const;

export function parseSkEventDateTime(date: string, time?: string): Date | null {
  const match = date.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  let hours = 0;
  let minutes = 0;
  if (time) {
    const timeMatch = time.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (timeMatch) {
      hours = Number(timeMatch[1]);
      minutes = Number(timeMatch[2]);
    }
  }
  const parsed = new Date(Number(year), Number(month) - 1, Number(day), hours, minutes);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function sortEventsByDate(events: QuizEvent[]): QuizEvent[] {
  return [...events].sort((a, b) => {
    const dateA = parseSkEventDateTime(a.date, a.time)?.getTime() ?? Number.POSITIVE_INFINITY;
    const dateB = parseSkEventDateTime(b.date, b.time)?.getTime() ?? Number.POSITIVE_INFINITY;
    return dateA - dateB || (a.venue ?? "").localeCompare(b.venue ?? "", "sk");
  });
}

/** Admin prehľad: najbližší budúci termín hore; kvíz vypnutý (`active === false`) úplne dole. */
export function sortEventsForAdminOverview(events: QuizEvent[]): QuizEvent[] {
  const now = Date.now();
  const ts = (e: QuizEvent) => parseSkEventDateTime(e.date, e.time)?.getTime() ?? Number.POSITIVE_INFINITY;

  return [...events].sort((a, b) => {
    const activeA = a.active !== false;
    const activeB = b.active !== false;
    if (activeA !== activeB) return activeA ? -1 : 1;

    const tA = ts(a);
    const tB = ts(b);
    const futureA = tA >= now;
    const futureB = tB >= now;
    if (futureA !== futureB) return futureA ? -1 : 1;
    const venueA = typeof a.venue === "string" ? a.venue : "";
    const venueB = typeof b.venue === "string" ? b.venue : "";
    if (futureA) return tA - tB || venueA.localeCompare(venueB, "sk");
    return tB - tA || venueA.localeCompare(venueB, "sk");
  });
}

/** 7 pri týždennom kvíze, inak 14. */
export function quizIntervalDays(event: { weeklyQuiz?: boolean } | null | undefined): number {
  return event?.weeklyQuiz === true ? 7 : 14;
}

/** Posun slovenského dátumu d.m.yyyy o počet dní. Čas dňa sa nepočíta. */
export function addDaysToSkDate(date: string, days: number): string | null {
  const parsed = parseSkEventDateTime(date);
  if (!parsed || !Number.isFinite(days)) return null;
  const next = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate() + days);
  if (Number.isNaN(next.getTime())) return null;
  return `${String(next.getDate()).padStart(2, "0")}.${String(next.getMonth() + 1).padStart(2, "0")}.${next.getFullYear()}`;
}

/** Termín na webe je ešte tento odohratý večer, takže ho treba posunúť. */
export function eventDateIsPlayedNight(eventDate: string, quizDate: string): boolean {
  const quiz = parseSkEventDateTime(quizDate);
  if (!quiz) return false;
  const current = parseSkEventDateTime(eventDate);
  if (!current) return true;
  return current.getTime() <= quiz.getTime();
}

export function formatSkWeekday(date: string): string | null {
  if (typeof date !== "string") return null;
  const match = date.trim().match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})$/);
  if (!match) return null;
  const [, day, month, year] = match;
  const parsed = new Date(Number(year), Number(month) - 1, Number(day));
  if (Number.isNaN(parsed.getTime())) return null;
  return SK_WEEKDAYS[parsed.getDay()];
}

export function formatEventDateLabel(date: string): string {
  const weekday = formatSkWeekday(date);
  return weekday ? `${weekday} - ${date}` : date;
}

export function isQuizVisible(event: QuizEvent): boolean {
  return event.active !== false;
}

export function isRegistrationOpen(event: Pick<QuizEvent, "registrationOpen">): boolean {
  return event.registrationOpen !== false;
}

export function isLeagueActive(event: QuizEvent): boolean {
  return event.leagueActive !== false;
}

export function isLeagueVisible(event: QuizEvent): boolean {
  if (event.leagueActive === false) return false;
  return event.leagueTable.length > 0 || event.pastResults.length > 0;
}

export function sortLeagueTable(table: LeagueEntry[]): LeagueEntry[] {
  return [...table]
    .sort(
      (a, b) =>
        b.points - a.points ||
        b.quizzesPlayed - a.quizzesPlayed ||
        a.teamName.localeCompare(b.teamName, "sk")
    )
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

function uniqueTeamNamesSorted(names: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of names) {
    const name = raw.trim();
    if (!name) continue;
    const key = name.toLocaleLowerCase("sk");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  return out.sort((a, b) => a.localeCompare(b, "sk"));
}

/** Unikátne názvy tímov z ligovej tabuľky — na autocomplete pri registrácii. */
export function leagueTeamNameSuggestions(leagueTable: LeagueEntry[]): string[] {
  return uniqueTeamNamesSorted(leagueTable.map((row) => row.teamName));
}

/** Tímy z ligy + minulých kvízov daného podniku (admin registrácie, zápis výsledkov). */
export function eventTeamNameSuggestions(event: Pick<QuizEvent, "leagueTable" | "pastResults">): string[] {
  const names: string[] = [];
  for (const row of event.leagueTable ?? []) names.push(row.teamName);
  for (const result of event.pastResults ?? []) {
    names.push(result.winnerTeam);
    for (const team of result.teams ?? []) names.push(team.teamName);
  }
  return uniqueTeamNamesSorted(names);
}

export function mergeLeagueTablesMax(a: LeagueEntry[], b: LeagueEntry[]): LeagueEntry[] {
  const map = new Map<string, LeagueEntry>();

  const upsert = (row: LeagueEntry) => {
    const name = row.teamName.trim();
    if (!name) return;
    const prev = map.get(name);
    if (!prev) {
      map.set(name, { ...row, teamName: name, rank: 0 });
      return;
    }
    map.set(name, {
      rank: 0,
      teamName: name,
      points: Math.max(prev.points, row.points),
      quizzesPlayed: Math.max(prev.quizzesPlayed, row.quizzesPlayed),
    });
  };

  for (const row of a) upsert(row);
  for (const row of b) upsert(row);
  return sortLeagueTable(Array.from(map.values()));
}

export function markDetailedResultsLeagueSynced(
  pastResults: PastResult[],
  appliedKeys?: Set<string>
): PastResult[] {
  return pastResults.map((result) => {
    if (!result.teams?.length) return result;
    if (appliedKeys && !appliedKeys.has(quizResultKey(result))) return result;
    if (result.leagueSynced) return result;
    return { ...result, leagueSynced: true };
  });
}

export function applyUnsyncedDetailedResultsToLeague(
  leagueTable: LeagueEntry[],
  pastResults: PastResult[]
): { leagueTable: LeagueEntry[]; appliedKeys: Set<string> } {
  const table = leagueTable.map((row) => ({ ...row, rank: 0 }));
  const appliedKeys = new Set<string>();

  const addContribution = (teamName: string, ligaPoints: number, quizzes = 1) => {
    const name = teamName.trim();
    if (!name) return;
    const existing = table.find((row) => teamKey(row.teamName) === teamKey(name));
    if (existing) {
      existing.points += ligaPoints;
      existing.quizzesPlayed += quizzes;
      return;
    }
    table.push({
      rank: 0,
      teamName: name,
      points: ligaPoints,
      quizzesPlayed: quizzes,
    });
  };

  for (const result of pastResults) {
    if (!result.teams?.length || result.leagueSynced) continue;
    appliedKeys.add(quizResultKey(result));
    for (const team of result.teams) {
      addContribution(team.teamName, team.ligaPoints, 1);
    }
  }

  return { leagueTable: sortLeagueTable(table), appliedKeys };
}

export function rebuildLeagueTableFromResults(
  pastResults: PastResult[],
  options?: { preserveFromTable?: LeagueEntry[] }
): LeagueEntry[] {
  const table: LeagueEntry[] = [];
  const detailedKeys = new Set<string>();

  const addContribution = (teamName: string, ligaPoints: number, quizzes = 1) => {
    const name = teamName.trim();
    if (!name) return;
    const existing = table.find((row) => teamKey(row.teamName) === teamKey(name));
    if (existing) {
      existing.points += ligaPoints;
      existing.quizzesPlayed += quizzes;
      return;
    }
    table.push({
      rank: 0,
      teamName: name,
      points: ligaPoints,
      quizzesPlayed: quizzes,
    });
  };

  for (const result of pastResults) {
    if (!result.teams?.length) continue;
    detailedKeys.add(quizResultKey(result));
    for (const team of result.teams) {
      addContribution(team.teamName, team.ligaPoints, 1);
    }
  }

  const preserveFromTable = options?.preserveFromTable ?? [];
  for (const result of pastResults) {
    if (result.teams?.length) continue;
    const key = quizResultKey(result);
    if (detailedKeys.has(key)) continue;

    const winner = result.winnerTeam?.trim();
    if (!winner) continue;

    const preserved = preserveFromTable.find((row) => row.teamName === winner);
    const estimatedPoints =
      preserved && preserved.quizzesPlayed > 0
        ? preserved.points / preserved.quizzesPlayed
        : Math.max(0, preserveFromTable.filter((row) => row.quizzesPlayed > 0).length - 1);

    addContribution(winner, estimatedPoints, 1);
  }

  const rebuilt = sortLeagueTable(table);
  if (preserveFromTable.length === 0) return rebuilt;
  return mergeLeagueTablesMax(rebuilt, preserveFromTable);
}

export function getVisibleLeagues(events: QuizEvent[]): QuizEvent[] {
  return sortEventsByDate(events.filter(isLeagueVisible));
}

export function collectEventTeamNames(event: QuizEvent, extra: string[] = []): string[] {
  const names = new Set<string>();

  for (const entry of event.leagueTable ?? []) {
    const name = entry.teamName?.trim();
    if (name) names.add(name);
  }

  for (const result of event.pastResults ?? []) {
    const winner = result.winnerTeam?.trim();
    if (winner) names.add(winner);
    for (const team of result.teams ?? []) {
      const name = team.teamName?.trim();
      if (name) names.add(name);
    }
  }

  for (const name of extra) {
    const trimmed = name?.trim();
    if (trimmed) names.add(trimmed);
  }

  return Array.from(names).sort((a, b) => a.localeCompare(b, "sk"));
}
