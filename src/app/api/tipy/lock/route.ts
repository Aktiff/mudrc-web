import { NextResponse } from "next/server";
import { getTipySessionFromCookies } from "@/lib/tipy-request";
import { lockTipyPicks } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function POST() {
  const session = getTipySessionFromCookies();
  if (!session) {
    return NextResponse.json({ error: "Prihlás sa cez Google." }, { status: 401 });
  }

  try {
    const entry = await lockTipyPicks(session.userId);
    return NextResponse.json({ ok: true, entry });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Zámok zlyhal";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
