/** Výsledok bez hotového kvízu z knižnice (projekcia v Canve). */
export const CANVAS_LIBRARY_QUIZ_ID = "__canvas__";

export function isCanvasLibraryQuiz(libraryQuizId?: string | null): boolean {
  return libraryQuizId === CANVAS_LIBRARY_QUIZ_ID;
}

/** Skutočný hotový kvíz z knižnice (nie Canva). */
export function isAssignedLibraryQuiz(libraryQuizId?: string | null): boolean {
  return Boolean(libraryQuizId?.trim() && !isCanvasLibraryQuiz(libraryQuizId));
}

/** „pc“ = projektor (klik / klávesnica), „mobil“ = moderátor ťuká na telefóne. */
export type PresentationDevice = "pc" | "mobil";

export function quizPresentationHref(
  quizId: string,
  options: { eventSlug?: string | null; device?: PresentationDevice } = {}
): string {
  const base = `/admin/hotove-kvizy/${encodeURIComponent(quizId.trim())}/prehrat`;
  const params = new URLSearchParams();
  const slug = options.eventSlug?.trim();
  if (slug) params.set("event", slug);
  if (options.device === "mobil") params.set("mobil", "1");
  const query = params.toString();
  return query ? `${base}?${query}` : base;
}

export function libraryQuizPresentationUrl(
  libraryQuizId?: string | null,
  eventSlug?: string | null,
  device: PresentationDevice = "pc"
): string | null {
  if (!isAssignedLibraryQuiz(libraryQuizId)) return null;
  return quizPresentationHref(libraryQuizId!, { eventSlug, device });
}

export function normalizeResultLibraryQuizId(libraryQuizId?: string | null): string | undefined {
  const trimmed = libraryQuizId?.trim();
  if (!trimmed) return undefined;
  return trimmed;
}

export function libraryQuizAssignmentLabel(
  libraryQuizId: string | undefined,
  titleById?: Map<string, string> | Record<string, string>
): string {
  if (!libraryQuizId || isCanvasLibraryQuiz(libraryQuizId)) return "Kvíz v Canve";
  const title =
    titleById instanceof Map
      ? titleById.get(libraryQuizId)
      : titleById?.[libraryQuizId];
  return title ?? "Hotový kvíz z knižnice";
}

/** Názov kvízu z knižnice, ktorý sa pri večeri naozaj použil. */
export function playedQuizLabel(
  result: { libraryQuizId?: string; quizType?: string },
  titleById: Record<string, string>,
  titlesReady: boolean
): string {
  if (!result.libraryQuizId || isCanvasLibraryQuiz(result.libraryQuizId)) return "Kvíz v Canve";
  const title = titleById[result.libraryQuizId]?.trim();
  if (title) return title;
  if (!titlesReady) return "…";
  return result.quizType?.trim() || "Hotový kvíz z knižnice";
}
