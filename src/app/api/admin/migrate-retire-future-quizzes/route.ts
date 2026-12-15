import { NextRequest, NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/admin-permissions";
import { retireFutureQuizzesInMemory } from "@/lib/retire-future-quizzes";
import { revalidatePublicEventPaths } from "@/lib/revalidate-public";
import {
  readAllEventsRaw,
  readRegistrations,
  updateEvents,
  updateRegistrations,
  type Registration,
} from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * One-time production migrate:
 * - clear futureQuizzes on every event
 * - seed adminNote from retired extras when note is empty
 * - merge same-calendar-day classic/special registrations onto event.date
 */
export async function POST(_req: NextRequest) {
  const ownerOrRes = requireOwnerSession(_req);
  if (ownerOrRes instanceof NextResponse) return ownerOrRes;

  const { events } = await readAllEventsRaw();
  const { registrations } = await readRegistrations();
  const retired = retireFutureQuizzesInMemory(events, registrations as Registration[]);

  await updateEvents(() => retired.events);
  if (retired.summary.registrationsMoved > 0 || retired.summary.duplicatesRemoved > 0) {
    await updateRegistrations(() => retired.registrations as Registration[], {
      destructive: retired.summary.duplicatesRemoved > 0,
    });
  }

  for (const detail of retired.summary.details) {
    if (detail.clearedExtras > 0) {
      await revalidatePublicEventPaths(detail.slug);
    }
  }

  return NextResponse.json(
    {
      ok: true,
      ...retired.summary,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
