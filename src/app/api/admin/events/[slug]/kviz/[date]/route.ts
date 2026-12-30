import { NextRequest, NextResponse } from "next/server";

import { revalidatePath } from "next/cache";

import { sortLeagueTable } from "@/lib/data";

import { findQuizResultIndex, normalizeDateKey } from "@/lib/quiz-result-key";

import { buildQuizTeamsDetail } from "@/lib/quiz-save";

import { collectPlayedTeamNames, getConflictingTeams } from "@/lib/quiz-library";
import { buildQuizUsageMap, normalizeGuestTeams } from "@/lib/quiz-library-usage";
import { teamKey } from "@/lib/poll";
import { isAssignedLibraryQuiz, normalizeResultLibraryQuizId } from "@/lib/quiz-result-library";

import { revalidatePublicEventPaths } from "@/lib/revalidate-public";
import { normalizeQuizTypeLabel } from "@/lib/quiz-type";
import {
  eventForSession,
  requireEventAccess,
  requireOwnerSession,
  requireQuizResultReadAccess,
  requireScoreEditAccess,
  scoreSaverFields,
} from "@/lib/admin-permissions";
import { moderatorCanAccessQuiz } from "@/lib/moderator-grants";

import { readTeamLinkRecords } from "@/lib/venue-teams";
import {
  deleteStoredQuiz,
  readAllEventsRaw,
  readAllStoredQuizzes,
  readQuizResult,
  rebuildLeagueTableForEvent,
  updateEvents,
  upsertStoredQuiz,
} from "@/lib/storage";



export const runtime = "nodejs";

export const dynamic = "force-dynamic";



type TeamEntry = { name: string; scores: number[]; total?: number; players?: number };



export async function GET(req: NextRequest, { params }: { params: { slug: string; date: string } }) {
  const sessionOrRes = await requireEventAccess(req, params.slug);
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;

  const data = await readQuizResult(params.slug, params.date);

  if (!data) {

    return NextResponse.json({ error: "Kvíz nebol nájdený alebo nemá dáta tímov." }, { status: 404 });

  }

  const readAccessOrRes = await requireQuizResultReadAccess(req, params.slug, data.result);
  if (readAccessOrRes instanceof NextResponse) return readAccessOrRes;

  return NextResponse.json(data, {

    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },

  });

}



export async function PUT(req: NextRequest, { params }: { params: { slug: string; date: string } }) {

  const body = await req.json();
  const { date: newDate, teams }: { date: string; teams: TeamEntry[] } = body;

  const validTeams = teams.filter((t) => t.name.trim());

  if (!newDate || validTeams.length < 2) {

    return NextResponse.json({ error: "Chyba vstupnych dat" }, { status: 400 });

  }



  const existing = await readQuizResult(params.slug, params.date);

  if (!existing) {

    return NextResponse.json({ error: "Result not found" }, { status: 404 });

  }

  const sessionOrRes = await requireScoreEditAccess(
    req,
    params.slug,
    existing.result.savedBy,
    existing.result.savedAt
  );
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;
  const saver = scoreSaverFields(sessionOrRes);



  const previousPlayers = new Map(
    (existing.result.teams ?? []).map((team) => [team.teamName.trim().toLowerCase(), team.players])
  );
  const teamsKeepingPlayers = validTeams.map((team) => {
    if (team.players != null) return team;
    const previous = previousPlayers.get(team.name.trim().toLowerCase());
    return previous && previous > 0 ? { ...team, players: previous } : team;
  });
  const built = buildQuizTeamsDetail(teamsKeepingPlayers);
  const previousGuests = new Map(
    (existing.result.teams ?? []).map((team) => [
      teamKey(team.teamName),
      normalizeGuestTeams(team.teamName, team.guestTeams),
    ])
  );
  const teamsDetail = built.teamsDetail.map((team) => {
    const guestTeams = previousGuests.get(teamKey(team.teamName)) ?? [];
    return guestTeams.length ? { ...team, guestTeams } : team;
  });
  const { sorted, winnerTeam, winnerTotal } = built;
  const playerCount = teamsDetail.reduce((sum, team) => sum + (team.players ?? 0), 0);
  const quizType = normalizeQuizTypeLabel(body.quizType) || existing.result.quizType;

  const quizId = existing.result.id ?? normalizeDateKey(existing.result.date);



  try {
    await upsertStoredQuiz({
      id: quizId,
      eventSlug: params.slug,
      date: newDate,
      winnerTeam,
      points: winnerTotal,
      teams: teamsDetail,
      libraryQuizId: existing.result.libraryQuizId,
      ...(quizType ? { quizType } : {}),
      savedBy: existing.result.savedBy ?? saver.savedBy,
      savedAt: existing.result.savedAt ?? saver.savedAt,
    });
  } catch (error) {
    console.error("upsertStoredQuiz PUT error:", error);
    return NextResponse.json({ error: "Chyba pri ukladani kvizu" }, { status: 500 });
  }

  try {

    const { events } = await updateEvents((events) => {

      const idx = events.findIndex((e) => e.slug === params.slug);

      if (idx === -1) throw new Error("NOT_FOUND");



      const event = events[idx];

      const resultIdx = findQuizResultIndex(event.pastResults, params.date);

      if (resultIdx === -1) throw new Error("RESULT_NOT_FOUND");



      const oldResult = event.pastResults[resultIdx];

      const table = [...(event.leagueTable ?? [])];



      if (oldResult.teams) {

        for (const ot of oldResult.teams) {

          const entry = table.find((r) => r.teamName === ot.teamName);

          if (!entry) continue;

          entry.points -= ot.ligaPoints;

          entry.quizzesPlayed -= 1;

          if (entry.points <= 0 && entry.quizzesPlayed <= 0) {

            table.splice(table.indexOf(entry), 1);

          }

        }

      }



      for (const team of sorted) {

        const pts = teamsDetail.find((row) => row.teamName === team.name)?.ligaPoints ?? 0;

        const row = table.find((r) => teamKey(r.teamName) === teamKey(team.name));

        if (row) {

          row.points += pts;

          row.quizzesPlayed += 1;

        } else {

          table.push({ rank: 0, teamName: team.name, points: pts, quizzesPlayed: 1 });

        }

      }



      const pastResults = [...event.pastResults];

      pastResults[resultIdx] = {
        id: quizId,
        date: newDate,
        winnerTeam,
        points: winnerTotal,
        teams: teamsDetail,
        leagueSynced: true,
        libraryQuizId: existing.result.libraryQuizId,
        ...(quizType ? { quizType } : {}),
        ...(playerCount > 0 ? { playerCount } : {}),
        savedBy: existing.result.savedBy ?? saver.savedBy,
        savedAt: existing.result.savedAt ?? saver.savedAt,
      };



      events[idx] = {

        ...event,

        leagueTable: sortLeagueTable(table),

        pastResults,

        leagueActive: true,

      };

      return events;

    });



    const updated = events.find((e) => e.slug === params.slug)!;

    revalidatePath("/liga");

    revalidatePath(`/liga/${params.slug}`);

    return NextResponse.json({ ok: true, event: eventForSession(sessionOrRes, updated) });

  } catch (error) {

    if (error instanceof Error && error.message === "NOT_FOUND") {

      return NextResponse.json({ error: "Not found" }, { status: 404 });

    }

    if (error instanceof Error && error.message === "RESULT_NOT_FOUND") {

      return NextResponse.json({ error: "Result not found" }, { status: 404 });

    }

    return NextResponse.json({ error: "Chyba pri ukladani kvizu" }, { status: 500 });

  }

}



async function updateQuizGuestTeams(
  req: NextRequest,
  slug: string,
  date: string,
  guestUpdate: { teamName?: string; guestTeams?: unknown }
) {
  const teamName = String(guestUpdate.teamName ?? "").trim();
  if (!teamName) {
    return NextResponse.json({ error: "Chýba tím." }, { status: 400 });
  }
  const existing = await readQuizResult(slug, date);
  if (!existing?.result?.teams?.length) {
    return NextResponse.json({ error: "Result not found" }, { status: 404 });
  }
  const sessionOrRes = await requireScoreEditAccess(
    req,
    slug,
    existing.result.savedBy,
    existing.result.savedAt
  );
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;
  const key = teamKey(teamName);
  const guestTeams = normalizeGuestTeams(teamName, guestUpdate.guestTeams);
  let found = false;
  const teams = existing.result.teams.map((team) => {
    if (teamKey(team.teamName) !== key) return team;
    found = true;
    if (!guestTeams.length) {
      const next = { ...team };
      delete next.guestTeams;
      return next;
    }
    return { ...team, guestTeams };
  });
  if (!found) {
    return NextResponse.json({ error: "Tím na tomto kvíze nie je." }, { status: 404 });
  }
  const quizId = existing.result.id ?? normalizeDateKey(existing.result.date);
  await upsertStoredQuiz({
    id: quizId,
    eventSlug: slug,
    date: existing.result.date,
    winnerTeam: existing.result.winnerTeam,
    points: existing.result.points,
    teams,
    libraryQuizId: existing.result.libraryQuizId,
    ...(existing.result.quizType?.trim() ? { quizType: existing.result.quizType.trim() } : {}),
    ...(existing.result.savedBy?.trim() ? { savedBy: existing.result.savedBy.trim() } : {}),
    ...(existing.result.savedAt?.trim() ? { savedAt: existing.result.savedAt.trim() } : {}),
  });
  return NextResponse.json({ ok: true, teams });
}

export async function PATCH(req: NextRequest, { params }: { params: { slug: string; date: string } }) {

  const body = (await req.json()) as {
    libraryQuizId?: string;
    guestUpdate?: { teamName?: string; guestTeams?: unknown };
  };
  if (body.guestUpdate) {
    return updateQuizGuestTeams(req, params.slug, params.date, body.guestUpdate);
  }
  const { libraryQuizId } = body;

  const normalizedLibraryQuizId = normalizeResultLibraryQuizId(libraryQuizId);

  if (!normalizedLibraryQuizId) {

    return NextResponse.json({ error: "Vyber hotový kvíz alebo „Kvíz v Canve“." }, { status: 400 });

  }



  const existing = await readQuizResult(params.slug, params.date);

  if (!existing?.result?.teams?.length) {

    return NextResponse.json({ error: "Result not found" }, { status: 404 });

  }

  const sessionOrRes = await requireScoreEditAccess(
    req,
    params.slug,
    existing.result.savedBy,
    existing.result.savedAt
  );
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;
  const session = sessionOrRes;



  const quizId = existing.result.id ?? normalizeDateKey(existing.result.date);

  const previousLibraryQuizId = existing.result.libraryQuizId;

  if (isAssignedLibraryQuiz(normalizedLibraryQuizId)) {
    if (
      session.role === "moderator" &&
      !(await moderatorCanAccessQuiz(session.username, normalizedLibraryQuizId!))
    ) {
      return NextResponse.json(
        { error: "Nemáš prístup k vybranému kvízu." },
        { status: 403 }
      );
    }
    const [storedQuizzes, { events }, linkedTeams] = await Promise.all([
      readAllStoredQuizzes(),
      readAllEventsRaw(),
      readTeamLinkRecords(),
    ]);
    const usages =
      buildQuizUsageMap(storedQuizzes, events, { eventSlug: params.slug, quizResultId: quizId }).get(
        normalizedLibraryQuizId!
      ) ?? [];
    const played = collectPlayedTeamNames(usages);
    const teamNames = (existing.result.teams ?? []).map((team) => team.teamName.trim()).filter(Boolean);
    const conflicts = getConflictingTeams(played, teamNames, linkedTeams);
    if (conflicts.length) {
      return NextResponse.json(
        {
          error: `Tieto tímy už hrali tento hotový kvíz: ${conflicts.join(", ")}. Vyber iný kvíz.`,
        },
        { status: 409 }
      );
    }
  }

  try {

    await upsertStoredQuiz({

      id: quizId,

      eventSlug: params.slug,

      date: existing.result.date,

      winnerTeam: existing.result.winnerTeam,

      points: existing.result.points,

      teams: existing.result.teams ?? [],

      libraryQuizId: normalizedLibraryQuizId,

      ...(existing.result.savedBy?.trim() ? { savedBy: existing.result.savedBy.trim() } : {}),

      ...(existing.result.savedAt?.trim() ? { savedAt: existing.result.savedAt.trim() } : {}),

    });

  } catch (error) {

    console.error("upsertStoredQuiz PATCH libraryQuizId error:", error);

    return NextResponse.json({ error: "Chyba pri ukladaní priradenia kvízu" }, { status: 500 });

  }



  try {

    await updateEvents((events) => {

      const idx = events.findIndex((e) => e.slug === params.slug);

      if (idx === -1) throw new Error("NOT_FOUND");



      const event = events[idx];

      const resultIdx = findQuizResultIndex(event.pastResults, params.date);

      if (resultIdx === -1) throw new Error("RESULT_NOT_FOUND");



      const pastResults = [...event.pastResults];

      pastResults[resultIdx] = {

        ...pastResults[resultIdx],

        libraryQuizId: normalizedLibraryQuizId,

      };

      events[idx] = { ...event, pastResults };

      return events;

    });

  } catch (error) {

    if (error instanceof Error && error.message === "NOT_FOUND") {

      return NextResponse.json({ error: "Not found" }, { status: 404 });

    }

    if (error instanceof Error && error.message === "RESULT_NOT_FOUND") {

      return NextResponse.json({ error: "Result not found" }, { status: 404 });

    }

    return NextResponse.json({ error: "Chyba pri ukladaní priradenia kvízu" }, { status: 500 });

  }



  await revalidatePublicEventPaths(params.slug);

  revalidatePath("/liga");



  const releasedLibraryQuizId =

    isAssignedLibraryQuiz(previousLibraryQuizId) &&

    !isAssignedLibraryQuiz(normalizedLibraryQuizId)

      ? previousLibraryQuizId

      : undefined;



  return NextResponse.json({ ok: true, libraryQuizId: normalizedLibraryQuizId, releasedLibraryQuizId });

}



export async function DELETE(req: NextRequest, { params }: { params: { slug: string; date: string } }) {
  const ownerOrRes = requireOwnerSession(req);
  if (ownerOrRes instanceof NextResponse) return ownerOrRes;

  const existing = await readQuizResult(params.slug, params.date);

  if (!existing) {

    return NextResponse.json({ error: "Result not found" }, { status: 404 });

  }



  try {

    await deleteStoredQuiz(params.slug, params.date);

  } catch (error) {

    console.error("deleteStoredQuiz error:", error);

    return NextResponse.json({ error: "Chyba pri mazani kvizu" }, { status: 500 });

  }



  try {

    await updateEvents(

      (events) => {

        const idx = events.findIndex((e) => e.slug === params.slug);

        if (idx === -1) throw new Error("NOT_FOUND");



        const event = events[idx];

        const resultIdx = findQuizResultIndex(event.pastResults, params.date);

        if (resultIdx === -1) throw new Error("RESULT_NOT_FOUND");



        const pastResults = event.pastResults.filter((_, i) => i !== resultIdx);

        events[idx] = { ...event, pastResults };

        return events;

      },

      { destructive: true }

    );



    const { events } = await updateEvents((events) => events);

    const event = events.find((entry) => entry.slug === params.slug);

    if (event) {

      const rebuilt = await rebuildLeagueTableForEvent(event);

      if (rebuilt.leagueTable.length > 0) {

        await updateEvents((all) =>

          all.map((entry) =>

            entry.slug === params.slug

              ? { ...entry, leagueTable: rebuilt.leagueTable, pastResults: rebuilt.pastResults, leagueActive: true }

              : entry

          )

        );

      }

    }



    await revalidatePublicEventPaths(params.slug);

    revalidatePath("/liga");

    revalidatePath(`/liga/${params.slug}`);



    return NextResponse.json({ ok: true });

  } catch (error) {

    if (error instanceof Error && error.message === "NOT_FOUND") {

      return NextResponse.json({ error: "Not found" }, { status: 404 });

    }

    if (error instanceof Error && error.message === "RESULT_NOT_FOUND") {

      return NextResponse.json({ error: "Result not found" }, { status: 404 });

    }

    return NextResponse.json({ error: "Chyba pri mazani kvizu" }, { status: 500 });

  }

}

