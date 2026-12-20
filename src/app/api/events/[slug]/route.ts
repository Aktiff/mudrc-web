import { NextResponse } from "next/server";
import { toPublicEvent } from "@/lib/public-events";
import { getEventsStorageMeta, readEvents } from "@/lib/storage";
import { collapseLeagueTable, leagueMergeGroups } from "@/lib/team-links";
import { readTeamLinkRecords } from "@/lib/venue-teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { slug: string } }) {
  const data = await readEvents();
  const storage = await getEventsStorageMeta();
  const event = data.events.find((e) => e.slug === params.slug);
  if (!event) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const groups = leagueMergeGroups(await readTeamLinkRecords());
  const publicEvent = toPublicEvent(event);
  const leagueTable = collapseLeagueTable(publicEvent.leagueTable ?? [], groups);
  return NextResponse.json({ ...publicEvent, leagueTable, _storage: storage }, {
    headers: { "Cache-Control": "public, max-age=0, s-maxage=30, stale-while-revalidate=120" },
  });
}
