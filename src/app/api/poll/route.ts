import { NextRequest, NextResponse } from "next/server";
import { getPollPublicData, upsertPollVote } from "@/lib/poll-storage";
import { readEvents, hasPersistentStorage } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function pollJson(data: unknown, status = 200) {
  return NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

export async function GET(req: NextRequest) {
  const slug = req.nextUrl.searchParams.get("slug");
  const venue = req.nextUrl.searchParams.get("venue") ?? undefined;
  if (!slug) {
    return pollJson({ error: "Chýba parameter slug." }, 400);
  }

  const data = await getPollPublicData(slug, venue);
  if (!data) {
    return pollJson({ error: "Anketa nie je dostupná." }, 404);
  }

  return pollJson(data);
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const eventSlug = String(body?.eventSlug ?? "").trim();
  const teamName = String(body?.teamName ?? "").trim();
  const optionDates = Array.isArray(body?.optionDates)
    ? body.optionDates.map((value: unknown) => String(value).trim()).filter(Boolean)
    : body?.optionDate
      ? [String(body.optionDate).trim()].filter(Boolean)
      : [];

  if (!eventSlug || !teamName || optionDates.length === 0) {
    return NextResponse.json({ error: "Chybajú údaje." }, { status: 400 });
  }

  if (!hasPersistentStorage()) {
    return NextResponse.json({ error: "Hlasovanie nie je momentálne dostupné." }, { status: 500 });
  }

  try {
    await upsertPollVote({ eventSlug, teamName, optionDates });
    const { events } = await readEvents({ fresh: true });
    const event = events.find((entry) => entry.slug === eventSlug);
    const data = await getPollPublicData(eventSlug, event?.venue);
    return pollJson({ ok: true, poll: data });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Neznáma chyba";
    if (message === "POLL_INACTIVE") {
      return NextResponse.json({ error: "Anketa nie je aktívna." }, { status: 404 });
    }
    if (message === "INVALID_OPTION") {
      return NextResponse.json({ error: "Neplatný termín." }, { status: 400 });
    }
    if (message === "NO_OPTIONS") {
      return NextResponse.json({ error: "Vyber aspoň jeden termín." }, { status: 400 });
    }
    if (message === "INVALID_TEAM") {
      return NextResponse.json({ error: "Zadaj názov tímu." }, { status: 400 });
    }
    console.error("poll vote failed:", error);
    return NextResponse.json({ error: "Hlas sa nepodarilo uložiť." }, { status: 500 });
  }
}
