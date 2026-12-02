import { NextResponse } from "next/server";
import { TIPY_PICK_COUNT } from "@/lib/tipy-config";
import { authDiagnostics } from "@/lib/tipy-auth";
import { getTipySessionFromCookies } from "@/lib/tipy-request";
import { getTipySmtpDiagnostics } from "@/lib/tipy-smtp";
import { getTipyStore, publicEntryView } from "@/lib/tipy-storage";

export const dynamic = "force-dynamic";

export async function GET() {
  const session = getTipySessionFromCookies();
  const store = await getTipyStore();

  const meEntry = session
    ? store.entries.find((e) => e.userId === session.userId) ?? null
    : null;

  const usersById = new Map(store.users.map((u) => [u.id, u]));

  return NextResponse.json({
    pickCount: TIPY_PICK_COUNT,
    contest: store.contest,
    celebrities: store.celebrities.map((c) => ({
      id: c.id,
      name: c.name,
      note: c.note ?? null,
      imageUrl: c.imageUrl ?? null,
      alive: c.alive,
      deathDate: c.deathDate ?? null,
      hasWikidata: !!c.wikidataId,
    })),
    me: session
      ? {
          ...session,
          entry: meEntry,
        }
      : null,
    board: store.entries.map((entry) => {
      const user = usersById.get(entry.userId);
      return {
        ...publicEntryView(entry, false),
        name: user?.name ?? "Tipér",
        email: user?.email ?? null,
        picture: user?.picture ?? null,
      };
    }),
    auth: authDiagnostics(),
    smtp: getTipySmtpDiagnostics(),
  });
}
