import { NextRequest, NextResponse } from "next/server";
import { requireAdminSession, requireOwnerSession } from "@/lib/admin-permissions";
import { listGrantedEventSlugs, listGrantedQuizIds } from "@/lib/moderator-grants";
import {
  collectGlobalUsedBankQuestionIds,
  collectPlayedTeamNames,
  collectUsedQuestionBodyKeys,
  parseTeamFilterInput,
} from "@/lib/quiz-library";
import { averagePointsByLibraryQuiz, buildQuizUsageMap, type QuizUsageExclude } from "@/lib/quiz-library-usage";
import { createLibraryQuiz, readAllLibraryQuizzes, readLibraryQuizSummaries } from "@/lib/quiz-library-storage";
import { describeQuizConflicts } from "@/lib/team-links";
import { readAllEventsRaw, readAllStoredQuizzes } from "@/lib/storage";
import { readVenueTeams } from "@/lib/venue-teams";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sessionOrRes = requireAdminSession(req);
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;
  const session = sessionOrRes;

  try {
    if (req.nextUrl.searchParams.get("usedKeys") === "1") {
      if (session.role !== "owner") {
        return NextResponse.json({ error: "Nemáš oprávnenie na túto akciu." }, { status: 403 });
      }
      const exclude = req.nextUrl.searchParams.get("exclude")?.trim() ?? "";
      const quizzes = await readAllLibraryQuizzes();
      const relevant = exclude ? quizzes.filter((quiz) => quiz.id !== exclude) : quizzes;
      return NextResponse.json(
        {
          usedBankQuestionIds: collectGlobalUsedBankQuestionIds(relevant),
          usedBodies: collectUsedQuestionBodyKeys(relevant),
        },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    const teamsParam = req.nextUrl.searchParams.get("teams") ?? "";
    const filterTeams = parseTeamFilterInput(teamsParam);

    let allowedQuizIds: Set<string> | null = null;
    let allowedEventSlugs: Set<string> | null = null;
    if (session.role === "moderator") {
      const [quizIds, eventSlugs] = await Promise.all([
        listGrantedQuizIds(session.username),
        listGrantedEventSlugs(session.username),
      ]);
      allowedQuizIds = new Set(quizIds);
      allowedEventSlugs = new Set(eventSlugs);
      if (allowedQuizIds.size === 0) {
        return NextResponse.json(
          { quizzes: [], filterTeams },
          { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
        );
      }
    }

    let excludeUsage: QuizUsageExclude | null = null;
    const excludeRaw = req.nextUrl.searchParams.get("excludeUsage")?.trim();
    if (excludeRaw) {
      const sep = excludeRaw.indexOf("|");
      if (sep > 0) {
        excludeUsage = {
          eventSlug: excludeRaw.slice(0, sep),
          quizResultId: excludeRaw.slice(sep + 1),
        };
      }
    }

    const [storedQuizzes, eventsData, venueTeams] = await Promise.all([
      readAllStoredQuizzes(),
      readAllEventsRaw(),
      filterTeams.length ? readVenueTeams() : Promise.resolve([]),
    ]);
    const usageMap = buildQuizUsageMap(storedQuizzes, eventsData.events, excludeUsage);
    const averagePoints = averagePointsByLibraryQuiz(storedQuizzes, excludeUsage);

    if (req.nextUrl.searchParams.get("usage") !== "1") {
      const allSummaries = await readLibraryQuizSummaries();
      const summaries = allowedQuizIds
        ? allSummaries.filter((quiz) => allowedQuizIds!.has(quiz.id))
        : allSummaries;
      const items = summaries
        .map((quiz) => {
          const allUsages = usageMap.get(quiz.id) ?? [];
          const allPlayedTeamNames = collectPlayedTeamNames(allUsages);
          const conflictingTeams = describeQuizConflicts(allPlayedTeamNames, filterTeams, venueTeams);
          const visibleUsages = allowedEventSlugs
            ? allUsages.filter((usage) => allowedEventSlugs!.has(usage.eventSlug))
            : allUsages;
          const visiblePlayedTeamNames = allowedEventSlugs
            ? collectPlayedTeamNames(visibleUsages)
            : allPlayedTeamNames;
          return {
            id: quiz.id,
            title: quiz.title,
            notes: quiz.notes,
            createdAt: quiz.createdAt,
            updatedAt: quiz.updatedAt,
            questions: Array.from({ length: quiz.questionCount }, () => ({ id: "" })),
            filledCount: quiz.filledCount,
            usageCount: visibleUsages.length,
            usages: visibleUsages,
            playedTeamNames: visiblePlayedTeamNames,
            conflictingTeams,
            isSafe: conflictingTeams.length === 0,
            averagePoints: averagePoints.get(quiz.id) ?? null,
          };
        })
        .sort((a, b) => {
          if (filterTeams.length && a.isSafe !== b.isSafe) return a.isSafe ? -1 : 1;
          return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
        });
      return NextResponse.json(
        { quizzes: items, filterTeams },
        { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
      );
    }

    const allQuizzes = await readAllLibraryQuizzes();
    const quizzes = allowedQuizIds
      ? allQuizzes.filter((quiz) => allowedQuizIds!.has(quiz.id))
      : allQuizzes;

    const items = quizzes
      .map((quiz) => {
        const allUsages = usageMap.get(quiz.id) ?? [];
        const allPlayedTeamNames = collectPlayedTeamNames(allUsages);
        const conflictingTeams = describeQuizConflicts(allPlayedTeamNames, filterTeams, venueTeams);
        const visibleUsages = allowedEventSlugs
          ? allUsages.filter((usage) => allowedEventSlugs!.has(usage.eventSlug))
          : allUsages;
        const visiblePlayedTeamNames = allowedEventSlugs
          ? collectPlayedTeamNames(visibleUsages)
          : allPlayedTeamNames;
        return {
          ...quiz,
          usageCount: visibleUsages.length,
          usages: visibleUsages,
          playedTeamNames: visiblePlayedTeamNames,
          conflictingTeams,
          isSafe: filterTeams.length === 0 || conflictingTeams.length === 0,
          averagePoints: averagePoints.get(quiz.id) ?? null,
        };
      })
      .sort((a, b) => {
        if (filterTeams.length && a.isSafe !== b.isSafe) return a.isSafe ? -1 : 1;
        if (a.usageCount !== b.usageCount) return a.usageCount - b.usageCount;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });

    return NextResponse.json(
      { quizzes: items, filterTeams },
      { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Nepodarilo sa načítať kvízy.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const ownerOrRes = requireOwnerSession(req);
  if (ownerOrRes instanceof NextResponse) return ownerOrRes;

  try {
    const body = (await req.json()) as { title?: string };
    const quiz = await createLibraryQuiz(body.title);
    return NextResponse.json(quiz);
  } catch (error) {
    console.error("createLibraryQuiz error:", error);
    const message = error instanceof Error ? error.message : "Nepodarilo sa vytvoriť kvíz.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
