import { NextRequest, NextResponse } from "next/server";
import { getTipySessionFromCookies } from "@/lib/tipy-request";
import { saveTipyPicks } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function PUT(req: NextRequest) {
  const session = getTipySessionFromCookies();
  if (!session) {
    return NextResponse.json({ error: "Prihlás sa cez Google." }, { status: 401 });
  }

  const body = (await req.json().catch(() => ({}))) as { celebrityIds?: string[] };
  try {
    const entry = await saveTipyPicks(session.userId, body.celebrityIds ?? []);
    return NextResponse.json({ ok: true, entry });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Uloženie zlyhalo";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
