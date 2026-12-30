import { cache } from "react";
import { isQuizVisible, sortEventsByDate, type QuizEvent } from "@/lib/data";
import { isValidStoredEvent } from "@/lib/event-normalize";
import { ensureExternalSilvesterEvent } from "@/lib/external-event";
import { ensurePayTestEvent } from "@/lib/pay-test-event";
import { getEventRegionSlug, isRegionSlug } from "@/lib/regions";
import { readEvents } from "@/lib/storage";

/** Drop admin-only fields before anything public sees the event. */
export function toPublicEvent(event: QuizEvent): QuizEvent {
  const { adminNote: _note, ownerPhone: _phone, futureQuizzes: _extras, ...publicEvent } = event;
  return publicEvent;
}

export const readPublicEvents = cache(async () => {
  await Promise.all([ensurePayTestEvent(), ensureExternalSilvesterEvent()]);
  const { events } = await readEvents();
  return sortEventsByDate(
    events.filter((event) => isValidStoredEvent(event) && isQuizVisible(event)).map(toPublicEvent)
  );
});

export async function getPublicEvent(regionParam: string, slug: string) {
  const bySlug = await getPublicEventBySlug(slug);
  if (!bySlug || !isRegionSlug(regionParam)) return null;
  if (getEventRegionSlug(bySlug) !== regionParam) return null;
  return bySlug;
}

export async function getPublicEventBySlug(slug: string) {
  const { events } = await readEvents();
  const event = events.find((entry) => entry.slug === slug);
  if (!event || !isValidStoredEvent(event) || !isQuizVisible(event)) return null;
  return toPublicEvent(event);
}
