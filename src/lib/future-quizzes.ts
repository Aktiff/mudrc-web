import { addDaysToSkDate, formatEventDateLabel, parseSkEventDateTime, type FutureQuiz, type QuizEvent } from "@/lib/data";
import { normalizeDateKey } from "@/lib/quiz-result-key";
import { normalizeQuizRules } from "@/lib/quiz-rules";
import { quizTypeOrDefault } from "@/lib/quiz-type";

export const FUTURE_QUIZ_LIMIT = 8;

export type PublicQuizCard = QuizEvent & {
  listingKey: string;
  /** Dátum špeciálneho termínu. Prázdne = najbližší bežný kvíz. */
  termQuery?: string;
};

function calendarDay(date: string): number | null {
  const parsed = parseSkEventDateTime(date);
  if (!parsed) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()).getTime();
}

function canonicalSkDate(date: string): string | null {
  const parsed = parseSkEventDateTime(date);
  if (!parsed) return null;
  const day = String(parsed.getDate()).padStart(2, "0");
  const month = String(parsed.getMonth() + 1).padStart(2, "0");
  return `${day}.${month}.${parsed.getFullYear()}`;
}

export function normalizeFutureQuizzes(raw: unknown): FutureQuiz[] {
  if (!Array.isArray(raw)) return [];
  const byId = new Map<string, FutureQuiz>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const row = item as Partial<FutureQuiz>;
    const date = canonicalSkDate(typeof row.date === "string" ? row.date : "") ?? "";
    if (!date) continue;
    const id = normalizeDateKey(date);
    if (!id || byId.has(id)) continue;
    byId.set(id, {
      id,
      date,
      time: typeof row.time === "string" && row.time.trim() ? row.time.trim() : "19:00",
      quizType: quizTypeOrDefault(row.quizType),
      registrationOpen: row.registrationOpen !== false,
      specialRules: normalizeQuizRules(row.specialRules),
      ...(Array.isArray(row.rules) ? { rules: normalizeQuizRules(row.rules) } : {}),
    });
  }
  return Array.from(byId.values())
    .sort((a, b) => (calendarDay(a.date) ?? 0) - (calendarDay(b.date) ?? 0))
    .slice(0, FUTURE_QUIZ_LIMIT);
}

export function futureQuizMatchesDate(quiz: Pick<FutureQuiz, "date" | "id">, date: string): boolean {
  const left = calendarDay(quiz.date);
  const right = calendarDay(date);
  if (left !== null && right !== null) return left === right;
  const key = normalizeDateKey(date);
  return key !== "" && (quiz.id === key || normalizeDateKey(quiz.date) === key);
}

export function findFutureQuiz(event: Pick<QuizEvent, "futureQuizzes">, date: string | undefined | null): FutureQuiz | null {
  const term = String(date ?? "").trim();
  if (!term) return null;
  return normalizeFutureQuizzes(event.futureQuizzes).find((quiz) => futureQuizMatchesDate(quiz, term)) ?? null;
}

export function futureQuizDateError(eventDate: string, date: string, existing: FutureQuiz[]): string {
  const day = calendarDay(date);
  if (day === null) return "Zadaj platný dátum.";
  const current = calendarDay(eventDate);
  if (current !== null && day === current) {
    return "Tento dátum je už bežný kvíz. Špeciálny termín musí mať iný deň.";
  }
  if (day < todayStamp()) return "Termín je v minulosti.";
  if (existing.some((quiz) => futureQuizMatchesDate(quiz, date))) return "Tento termín už v podniku je.";
  if (existing.length >= FUTURE_QUIZ_LIMIT) return `Najviac ${FUTURE_QUIZ_LIMIT} ďalších termínov.`;
  return "";
}

function todayStamp(): number {
  const today = new Date();
  return new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
}

export type UpcomingNight = {
  date: string;
  time: string;
  quizType: string;
  registrationOpen: boolean;
  /** Vyplnené pri špeciálnom termíne, nie pri bežnom kvíze podniku. */
  extraId?: string;
};

/**
 * One active night per venue: the current event date only.
 * Special/next-quiz extras (`futureQuizzes`) are retired and never listed.
 */
export function upcomingNights(event: Pick<QuizEvent, "date" | "time" | "quizType" | "registrationOpen" | "futureQuizzes">): UpcomingNight[] {
  const today = todayStamp();
  const mainDay = calendarDay(event.date);
  if (mainDay === null || mainDay < today) return [];
  return [
    {
      date: event.date,
      time: event.time,
      quizType: quizTypeOrDefault(event.quizType),
      registrationOpen: event.registrationOpen !== false,
    },
  ];
}

export function nearestUpcomingNight(
  event: Pick<QuizEvent, "date" | "time" | "quizType" | "registrationOpen" | "futureQuizzes">
): UpcomingNight | null {
  return upcomingNights(event)[0] ?? null;
}

/** Public listing: only the current venue term (no parallel special/next-quiz cards). */
export function visiblePublicNights(
  event: Pick<QuizEvent, "date" | "time" | "quizType" | "registrationOpen" | "futureQuizzes">
): UpcomingNight[] {
  return upcomingNights(event);
}

/** Ďalší bežný termín o 7 alebo 14 dní. */
export function nextGeneralDateSkippingSpecials(
  playedDate: string,
  _extras: FutureQuiz[] | undefined,
  intervalDays = 14
): string | null {
  const step = intervalDays === 7 ? 7 : 14;
  return addDaysToSkDate(playedDate, step);
}

export function upcomingFutureQuizzes(event: Pick<QuizEvent, "futureQuizzes">): FutureQuiz[] {
  const today = new Date();
  const todayDay = new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime();
  return normalizeFutureQuizzes(event.futureQuizzes).filter((quiz) => {
    const day = calendarDay(quiz.date);
    return day !== null && day >= todayDay;
  });
}

export function publicQuizCards(events: QuizEvent[]): PublicQuizCard[] {
  const cards: PublicQuizCard[] = [];
  for (const event of events) {
    if (visiblePublicNights(event).length === 0) continue;
    cards.push({ ...event, listingKey: event.slug });
  }
  return cards.sort((a, b) => {
    const aTime = parseSkEventDateTime(a.date, a.time)?.getTime() ?? Number.POSITIVE_INFINITY;
    const bTime = parseSkEventDateTime(b.date, b.time)?.getTime() ?? Number.POSITIVE_INFINITY;
    return aTime - bTime || a.venue.localeCompare(b.venue, "sk");
  });
}

/** @deprecated Special terms removed — always returns the base event. */
export function eventForPublicTerm(event: QuizEvent, _termin?: string | undefined): QuizEvent {
  return event;
}

export type RegistrationTermGroup<T> = {
  key: string;
  date: string;
  title: string;
  registrations: T[];
};

/**
 * Active term = `event.date` (empty quizDate counts as active).
 * Leftover rows on other dates stay in stray groups for admin visibility — they are not
 * registrable terms and do not create a second open registration.
 */
export function groupRegistrationsByTerm<T extends { quizDate?: string }>(
  registrations: T[],
  event: Pick<QuizEvent, "date" | "quizType" | "futureQuizzes">
): RegistrationTermGroup<T>[] {
  const nearest: T[] = [];
  const stray = new Map<string, { date: string; list: T[] }>();

  for (const reg of registrations) {
    const term = reg.quizDate?.trim() ?? "";
    if (!term || futureQuizMatchesDate({ id: "", date: term }, event.date)) {
      nearest.push(reg);
      continue;
    }
    const canonical = canonicalSkDate(term);
    const date = canonical ?? term;
    const key = normalizeDateKey(date) || date;
    const row = stray.get(key) ?? { date, list: [] };
    row.list.push(reg);
    stray.set(key, row);
  }

  return [
    {
      key: "nearest",
      date: event.date,
      title: `${formatEventDateLabel(event.date)} · ${quizTypeOrDefault(event.quizType)}`,
      registrations: nearest,
    },
    ...Array.from(stray.entries()).map(([key, row]) => ({
      key,
      date: row.date,
      title: formatEventDateLabel(row.date),
      registrations: row.list,
    })),
  ];
}

export type RegistrationTermChoice = {
  /** Prázdne = hlavný termín podniku (event.date). */
  value: string;
  date: string;
  label: string;
};

/** One active registration term per venue. */
export function registrationTermChoices(
  event: Pick<QuizEvent, "date" | "quizType" | "futureQuizzes">
): RegistrationTermChoice[] {
  return [
    {
      value: "",
      date: event.date,
      label: `${formatEventDateLabel(event.date)} · ${quizTypeOrDefault(event.quizType)}`,
    },
  ];
}

/**
 * Move target for leftover (stranded) registrations from retired special terms:
 * only the active venue term.
 */
export function registrationMoveTargets(
  event: Pick<QuizEvent, "date" | "quizType" | "futureQuizzes">,
  currentDate: string
): RegistrationTermChoice[] {
  const current = currentDate.trim() || event.date;
  if (futureQuizMatchesDate({ id: "", date: current }, event.date)) return [];
  return registrationTermChoices(event);
}

/** Prázdny výber = najbližší kvíz. Inak len skupina s týmto dátumom. */
export function registrationGroupsForTerm<T>(
  groups: RegistrationTermGroup<T>[],
  selectedDate: string
): RegistrationTermGroup<T>[] {
  const term = selectedDate.trim();
  if (!term) return groups.filter((group) => group.key === "nearest");
  return groups.filter((group) => futureQuizMatchesDate({ id: "", date: group.date }, term));
}

/** Skupiny s aspoň jednou registráciou, zoradené chronologicky podľa dátumu termínu. */
export function registrationGroupsWithTeams<T>(
  groups: RegistrationTermGroup<T>[]
): RegistrationTermGroup<T>[] {
  return groups
    .filter((group) => group.registrations.length > 0)
    .slice()
    .sort(
      (a, b) =>
        (calendarDay(a.date) ?? Number.POSITIVE_INFINITY) -
        (calendarDay(b.date) ?? Number.POSITIVE_INFINITY)
    );
}

/** Rovnaký večer. Registrácia bez dátumu patrí k najbližšiemu termínu. */
export function registrationOnTerm(
  reg: { quizDate?: string },
  termDate: string,
  nearestDate: string
): boolean {
  const stored = reg.quizDate?.trim() || nearestDate;
  return futureQuizMatchesDate({ id: "", date: stored }, termDate);
}
