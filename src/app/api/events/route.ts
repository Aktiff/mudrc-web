import { NextResponse } from "next/server";
import { readEvents, getEventsStorageMeta } from "@/lib/storage";
import { getVisibleLeagues, isQuizVisible, sortEventsByDate, type QuizEvent } from "@/lib/data";
import { ensureExternalSilvesterEvent } from "@/lib/external-event";
import { ensurePayTestEvent } from "@/lib/pay-test-event";
import { toPublicEvent } from "@/lib/public-events";
import { collapseLeagueTable, leagueMergeGroups } from "@/lib/team-links";
import { readTeamLinkRecords } from "@/lib/venue-teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  await Promise.all([ensurePayTestEvent(), ensureExternalSilvesterEvent()]);
  const { events } = await readEvents();
  const storage = await getEventsStorageMeta();
  const view = new URL(req.url).searchParams.get("view");

  const filtered =
    view === "liga"
      ? await withMergedLeagueTables(getVisibleLeagues(events).map(toPublicEvent))
      : sortEventsByDate(events.filter(isQuizVisible).map(toPublicEvent));

  return NextResponse.json(
    { events: filtered, _storage: storage },
    {
      headers: {
        "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=120",
      },
    }
  );
}

async function withMergedLeagueTables(events: QuizEvent[]): Promise<QuizEvent[]> {
  const groups = leagueMergeGroups(await readTeamLinkRecords());
  if (!groups.length) return events;
  return events.map((event) => ({
    ...event,
    leagueTable: collapseLeagueTable(event.leagueTable ?? [], groups),
  }));
}
