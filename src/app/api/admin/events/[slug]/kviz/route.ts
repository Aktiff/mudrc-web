import { NextRequest, NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { eventDateIsPlayedNight, quizIntervalDays, sortLeagueTable } from "@/lib/data";
import { teamKey } from "@/lib/poll";
import { normalizeDateKey } from "@/lib/quiz-result-key";
import { buildQuizTeamsDetail } from "@/lib/quiz-save";
import { collectPlayedTeamNames, getConflictingTeams } from "@/lib/quiz-library";
import { buildQuizUsageMap } from "@/lib/quiz-library-usage";
import {
  isAssignedLibraryQuiz,
  isCanvasLibraryQuiz,
  normalizeResultLibraryQuizId,
} from "@/lib/quiz-result-library";
import { revalidatePublicEventPaths } from "@/lib/revalidate-public";
import { futureQuizMatchesDate, nextGeneralDateSkippingSpecials } from "@/lib/future-quizzes";
import { quizTypeOrDefault } from "@/lib/quiz-type";
import { requireScoreCreateAccess, scoreSaverFields } from "@/lib/admin-permissions";
import { moderatorCanAccessQuiz } from "@/lib/moderator-grants";
import {
  hasQuizForDate,
  readAllEventsRaw,
  readAllStoredQuizzes,
  readEvents,
  readStoredQuiz,
  updateEvents,
  upsertStoredQuiz,
} from "@/lib/storage";
import { readTeamLinkRecords } from "@/lib/venue-teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type TeamEntry = { name: string; scores: number[]; total?: number; players?: number };

export async function POST(req: NextRequest, { params }: { params: { slug: string } }) {
  const sessionOrRes = await requireScoreCreateAccess(req, params.slug);
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;
  const session = sessionOrRes;
  const saver = scoreSaverFields(session);

  const body = await req.json();
  const { date, teams, libraryQuizId }: { date: string; teams: TeamEntry[]; libraryQuizId?: string } = body;
  const quizType = quizTypeOrDefault(body.quizType);
  if (!date || !teams?.length) {
    return NextResponse.json({ error: "Chýba dátum alebo tímy" }, { status: 400 });
  }
  const normalizedLibraryQuizId = normalizeResultLibraryQuizId(libraryQuizId);
  if (!normalizedLibraryQuizId) {
    return NextResponse.json(
      { error: "Vyber hotový kvíz z knižnice alebo „Kvíz v Canve“." },
      { status: 400 }
    );
  }

  const { sorted, teamsDetail, winnerTeam, winnerTotal, responseLigaPoints } = buildQuizTeamsDetail(teams);
  const playerCount = teamsDetail.reduce((sum, team) => sum + (team.players ?? 0), 0);
  const resultId = normalizeDateKey(date);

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
    const usages = buildQuizUsageMap(storedQuizzes, events).get(normalizedLibraryQuizId!) ?? [];
    const played = collectPlayedTeamNames(usages);
    const teamNames = sorted.map((team) => team.name.trim()).filter(Boolean);
    const conflicts = getConflictingTeams(played, teamNames, linkedTeams);
    if (conflicts.length) {
      return NextResponse.json(
        {
          error: `Tieto tímy už hrali tento hotový kvíz: ${conflicts.join(", ")}. Vyber iný kvíz z knižnice.`,
        },
        { status: 409 }
      );
    }
  }

  if (await hasQuizForDate(params.slug, date)) {
    return NextResponse.json(
      { error: "Kvíz s týmto dátumom je už vytvorený. Zvoľ iný dátum alebo existujúci kvíz uprav vo Výsledkoch." },
      { status: 409 }
    );
  }

  try {
    await upsertStoredQuiz({
      id: resultId,
      eventSlug: params.slug,
      date,
      winnerTeam,
      points: winnerTotal,
      teams: teamsDetail,
      libraryQuizId: normalizedLibraryQuizId,
      quizType,
      savedBy: saver.savedBy,
      savedAt: saver.savedAt,
    });
  } catch (error) {
    console.error("upsertStoredQuiz error:", error);
    const message = error instanceof Error ? error.message : "Chyba pri ukladaní kvízu";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  let nextEventDate: string | null = null;
  try {
    await updateEvents((events) => {
      const idx = events.findIndex((e) => e.slug === params.slug);
      if (idx === -1) throw new Error("NOT_FOUND");

      const event = events[idx];
      const extras = event.futureQuizzes ?? [];
      const playedIsExtra = extras.some((quiz) => futureQuizMatchesDate(quiz, date));
      const advanced = nextGeneralDateSkippingSpecials(date, extras, quizIntervalDays(event));
      if (advanced && eventDateIsPlayedNight(event.date, date) && !playedIsExtra) nextEventDate = advanced;
      const futureQuizzes = playedIsExtra
        ? (event.futureQuizzes ?? []).filter((quiz) => !futureQuizMatchesDate(quiz, date))
        : event.futureQuizzes;
      const table = [...(event.leagueTable ?? [])];
      sorted.forEach((team) => {
        const pts = teamsDetail.find((row) => row.teamName === team.name)?.ligaPoints ?? 0;
        const existing = table.find((r) => teamKey(r.teamName) === teamKey(team.name));
        if (existing) {
          existing.points += pts;
          existing.quizzesPlayed += 1;
        } else {
          table.push({ rank: 0, teamName: team.name, points: pts, quizzesPlayed: 1 });
        }
      });

      table.sort((a, b) => b.points - a.points || b.quizzesPlayed - a.quizzesPlayed);
      const sortedTable = sortLeagueTable(table);
      const pastResults = [
        ...(event.pastResults ?? []).filter((r) => normalizeDateKey(r.date) !== resultId && r.id !== resultId),
        {
          id: resultId,
          date,
          winnerTeam,
          points: winnerTotal,
          teams: teamsDetail,
          leagueSynced: true,
          libraryQuizId: normalizedLibraryQuizId,
          quizType,
          savedBy: saver.savedBy,
          savedAt: saver.savedAt,
          ...(playerCount > 0 ? { playerCount } : {}),
        },
      ];

      events[idx] = {
        ...event,
        leagueTable: sortedTable,
        pastResults,
        leagueActive: true,
        ...(playedIsExtra ? { futureQuizzes } : {}),
        ...(nextEventDate ? { date: nextEventDate, registrationOpen: true } : {}),
      };
      return events;    });
  } catch (error) {
    if (error instanceof Error && error.message === "NOT_FOUND") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    console.error("POST kviz league update error:", error);
    const message = error instanceof Error ? error.message : "Chyba pri ukladaní ligy";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const savedQuiz = await readStoredQuiz(params.slug, resultId);
  if (!savedQuiz?.teams?.length) {
    return NextResponse.json(
      { error: "Kvíz sa nepodarilo uložiť. Skús znova o chvíľu." },
      { status: 500 }
    );
  }

  const { events } = await readEvents();
  const saved = events.find((e) => e.slug === params.slug);

  await revalidatePublicEventPaths(params.slug);
  revalidatePath("/liga");

  return NextResponse.json({
    ok: true,
    winnerTeam,
    event: saved,
    ligaPoints: responseLigaPoints,
    canvasQuiz: isCanvasLibraryQuiz(normalizedLibraryQuizId),
    nextEventDate,
  });
}
