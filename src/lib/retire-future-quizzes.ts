import type { FutureQuiz, QuizEvent } from "@/lib/data";
import { formatEventDateLabel } from "@/lib/data";
import {
  futureQuizMatchesDate,
  normalizeFutureQuizzes,
} from "@/lib/future-quizzes";
import {
  dedupeRegistrationsPreferNewest,
  registrationMatchesEvent,
  type RegistrationSlotLike,
} from "@/lib/registration-utils";

/** Build a private admin note from retired special terms (never shown publicly). */
export function adminNoteFromFutureQuizzes(extras: FutureQuiz[]): string {
  const lines = normalizeFutureQuizzes(extras).map((quiz) => {
    const type = (quiz.quizType || "").trim() || "Kvíz";
    return `${type} ${formatEventDateLabel(quiz.date)}`.trim();
  });
  return lines.join("; ");
}

export type RetireFutureQuizzesEventResult = {
  slug: string;
  clearedExtras: number;
  seededNote: boolean;
  movedRegistrations: number;
  removedDuplicateIds: string[];
};

export type RetireFutureQuizzesResult = {
  eventsUpdated: number;
  registrationsMoved: number;
  duplicatesRemoved: number;
  details: RetireFutureQuizzesEventResult[];
};

function sameCalendarDay(a: string, b: string): boolean {
  return futureQuizMatchesDate({ id: "", date: a }, b);
}

/**
 * Merge classic + special-term registrations that land on the same calendar day
 * onto the venue's single active term (`event.date`). Does not delete teams —
 * duplicates for the same team+slot collapse to the newest row.
 */
export function consolidateRegistrationsOntoActiveTerm<T extends RegistrationSlotLike>(
  registrations: T[],
  event: Pick<QuizEvent, "slug" | "venue" | "date" | "futureQuizzes">
): { registrations: T[]; movedIds: string[]; removedDuplicateIds: string[] } {
  const extras = normalizeFutureQuizzes(event.futureQuizzes);
  const activeDate = event.date.trim();
  if (!activeDate) {
    return { registrations, movedIds: [], removedDuplicateIds: [] };
  }

  const sameDayExtraKeys = new Set(
    extras.filter((quiz) => sameCalendarDay(quiz.date, activeDate)).map((quiz) => quiz.date)
  );

  const movedIds: string[] = [];
  const next = registrations.map((reg) => {
    if (!registrationMatchesEvent(reg, event.slug, event.venue)) return reg;
    const term = (reg.quizDate ?? "").trim();
    // Empty quizDate already belongs to the active/nearest term — leave it.
    if (!term) return reg;
    const matchesActive = sameCalendarDay(term, activeDate);
    const matchesSameDayExtra = Array.from(sameDayExtraKeys).some((extraDate) =>
      sameCalendarDay(term, extraDate)
    );
    if (!matchesActive && !matchesSameDayExtra) return reg;
    if (term === activeDate) return reg;
    if (reg.id) movedIds.push(reg.id);
    return { ...reg, quizDate: activeDate };
  });

  const eventRows = next.filter((reg) => registrationMatchesEvent(reg, event.slug, event.venue));
  const others = next.filter((reg) => !registrationMatchesEvent(reg, event.slug, event.venue));
  const { kept, removedIds } = dedupeRegistrationsPreferNewest(eventRows, activeDate);
  return {
    registrations: [...others, ...kept],
    movedIds,
    removedDuplicateIds: removedIds,
  };
}

/**
 * Pure retire pass: clear `futureQuizzes`, optionally seed `adminNote`,
 * and consolidate same-day registrations onto `event.date`.
 */
export function retireFutureQuizzesInMemory<T extends RegistrationSlotLike>(
  events: QuizEvent[],
  registrations: T[]
): {
  events: QuizEvent[];
  registrations: T[];
  summary: RetireFutureQuizzesResult;
} {
  let regs = registrations.slice();
  const details: RetireFutureQuizzesEventResult[] = [];
  let eventsUpdated = 0;
  let registrationsMoved = 0;
  let duplicatesRemoved = 0;

  const nextEvents = events.map((event) => {
    const extras = normalizeFutureQuizzes(event.futureQuizzes);
    const consolidated = consolidateRegistrationsOntoActiveTerm(regs, event);
    regs = consolidated.registrations;
    registrationsMoved += consolidated.movedIds.length;
    duplicatesRemoved += consolidated.removedDuplicateIds.length;

    const hadExtras = extras.length > 0;
    const note = (event.adminNote ?? "").trim();
    const seededNote = hadExtras && !note;
    const nextNote = seededNote ? adminNoteFromFutureQuizzes(extras) : event.adminNote;

    if (hadExtras || consolidated.movedIds.length || consolidated.removedDuplicateIds.length || seededNote) {
      eventsUpdated += hadExtras || seededNote ? 1 : 0;
      details.push({
        slug: event.slug,
        clearedExtras: extras.length,
        seededNote,
        movedRegistrations: consolidated.movedIds.length,
        removedDuplicateIds: consolidated.removedDuplicateIds,
      });
    }

    const { futureQuizzes: _drop, ...withoutExtras } = event;
    return {
      ...withoutExtras,
      ...(nextNote !== undefined ? { adminNote: nextNote } : {}),
    };
  });

  return {
    events: nextEvents,
    registrations: regs,
    summary: {
      eventsUpdated,
      registrationsMoved,
      duplicatesRemoved,
      details: details.filter((row) => row.clearedExtras > 0 || row.movedRegistrations > 0 || row.seededNote),
    },
  };
}
