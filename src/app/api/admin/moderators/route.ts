import { NextRequest, NextResponse } from "next/server";
import { findModeratorByUsername, MODERATOR_USERS } from "@/lib/admin-auth";
import { getAdminSessionFromRequest, isOwnerRequest } from "@/lib/admin-session";
import {
  grantModeratorAccess,
  grantModeratorQuizAccess,
  listGrantsForEvent,
  readAllModeratorAccess,
  revokeModeratorAccess,
  revokeModeratorQuizAccess,
  setModeratorPermissions,
} from "@/lib/moderator-grants";
import { readLibraryQuiz, readLibraryQuizSummaries } from "@/lib/quiz-library-storage";
import { readAllEventsRaw } from "@/lib/storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!isOwnerRequest(req)) {
    return NextResponse.json({ error: "Nemáš oprávnenie na túto akciu." }, { status: 403 });
  }
  const slug = req.nextUrl.searchParams.get("slug")?.trim();
  const username = req.nextUrl.searchParams.get("username")?.trim().toLowerCase();
  const access = await readAllModeratorAccess();
  let grants = slug ? await listGrantsForEvent(slug) : access.grants;
  let quizGrants = access.quizGrants;
  if (username) {
    grants = grants.filter((g) => g.username.toLowerCase() === username);
    quizGrants = quizGrants.filter((g) => g.username.toLowerCase() === username);
  }
  return NextResponse.json(
    {
      moderators: MODERATOR_USERS.map((user) => user.username),
      grants,
      quizGrants,
    },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
  );
}

export async function POST(req: NextRequest) {
  if (!isOwnerRequest(req)) {
    return NextResponse.json({ error: "Nemáš oprávnenie na túto akciu." }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    eventSlug?: string;
    quizId?: string;
  };
  const username = String(body.username ?? "").trim();
  const eventSlug = String(body.eventSlug ?? "").trim();
  const quizId = String(body.quizId ?? "").trim();
  if (!findModeratorByUsername(username)) {
    return NextResponse.json({ error: "Neznámy moderátor." }, { status: 404 });
  }
  const session = getAdminSessionFromRequest(req);
  const grantedBy = session?.username ?? "owner";

  if (quizId) {
    const quiz = await readLibraryQuiz(quizId);
    if (!quiz) {
      return NextResponse.json({ error: "Kvíz neexistuje." }, { status: 404 });
    }
    try {
      const quizGrant = await grantModeratorQuizAccess({ username, quizId, grantedBy });
      return NextResponse.json({ ok: true, quizGrant });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chyba pri udeľovaní práv.";
      return NextResponse.json({ error: message }, { status: 500 });
    }
  }

  if (!eventSlug) {
    return NextResponse.json({ error: "Chýba udalosť alebo kvíz." }, { status: 400 });
  }
  const { events } = await readAllEventsRaw();
  if (!events.some((event) => event.slug === eventSlug)) {
    return NextResponse.json({ error: "Udalosť neexistuje." }, { status: 404 });
  }
  try {
    const grant = await grantModeratorAccess({ username, eventSlug, grantedBy });
    return NextResponse.json({ ok: true, grant });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chyba pri udeľovaní práv.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  if (!isOwnerRequest(req)) {
    return NextResponse.json({ error: "Nemáš oprávnenie na túto akciu." }, { status: 403 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    username?: string;
    eventSlugs?: unknown;
    quizIds?: unknown;
  };
  const username = String(body.username ?? "").trim();
  if (!findModeratorByUsername(username)) {
    return NextResponse.json({ error: "Neznámy moderátor." }, { status: 404 });
  }

  let eventSlugs: string[] | undefined;
  if (body.eventSlugs !== undefined) {
    if (!Array.isArray(body.eventSlugs)) {
      return NextResponse.json({ error: "Neplatný zoznam udalostí." }, { status: 400 });
    }
    const requested = Array.from(
      new Set(body.eventSlugs.map((value) => String(value ?? "").trim()).filter(Boolean))
    );
    const { events } = await readAllEventsRaw();
    const validSlugs = new Set(events.map((event) => event.slug));
    const unknown = requested.find((slug) => !validSlugs.has(slug));
    if (unknown) {
      return NextResponse.json({ error: `Udalosť „${unknown}“ neexistuje.` }, { status: 404 });
    }
    eventSlugs = requested;
  }

  let quizIds: string[] | undefined;
  if (body.quizIds !== undefined) {
    if (!Array.isArray(body.quizIds)) {
      return NextResponse.json({ error: "Neplatný zoznam kvízov." }, { status: 400 });
    }
    const requested = Array.from(
      new Set(body.quizIds.map((value) => String(value ?? "").trim()).filter(Boolean))
    );
    const summaries = await readLibraryQuizSummaries();
    const validIds = new Set(summaries.map((quiz) => quiz.id));
    const unknown = requested.find((id) => !validIds.has(id));
    if (unknown) {
      return NextResponse.json({ error: `Kvíz „${unknown}“ neexistuje.` }, { status: 404 });
    }
    quizIds = requested;
  }

  if (eventSlugs === undefined && quizIds === undefined) {
    return NextResponse.json({ error: "Chýba zoznam udalostí alebo kvízov." }, { status: 400 });
  }

  try {
    const session = getAdminSessionFromRequest(req);
    const updated = await setModeratorPermissions({
      username,
      eventSlugs,
      quizIds,
      grantedBy: session?.username ?? "owner",
    });
    return NextResponse.json({ ok: true, grants: updated.grants, quizGrants: updated.quizGrants });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chyba pri ukladaní prístupov.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  if (!isOwnerRequest(req)) {
    return NextResponse.json({ error: "Nemáš oprávnenie na túto akciu." }, { status: 403 });
  }
  const fromQueryUser = req.nextUrl.searchParams.get("username")?.trim() ?? "";
  const fromQuerySlug = req.nextUrl.searchParams.get("eventSlug")?.trim() ?? "";
  const fromQueryQuiz = req.nextUrl.searchParams.get("quizId")?.trim() ?? "";
  let username = fromQueryUser;
  let eventSlug = fromQuerySlug;
  let quizId = fromQueryQuiz;
  if (!username || (!eventSlug && !quizId)) {
    const body = (await req.json().catch(() => ({}))) as {
      username?: string;
      eventSlug?: string;
      quizId?: string;
    };
    username = username || String(body.username ?? "").trim();
    eventSlug = eventSlug || String(body.eventSlug ?? "").trim();
    quizId = quizId || String(body.quizId ?? "").trim();
  }
  if (!username || (!eventSlug && !quizId)) {
    return NextResponse.json({ error: "Chýba moderátor alebo udalosť / kvíz." }, { status: 400 });
  }
  const removed = quizId
    ? await revokeModeratorQuizAccess(username, quizId)
    : await revokeModeratorAccess(username, eventSlug);
  return NextResponse.json({ ok: true, removed });
}
