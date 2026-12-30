import { NextRequest, NextResponse } from "next/server";
import type { AdminSession } from "@/lib/admin-auth";
import type { QuizEvent } from "@/lib/data";
import { getAdminSessionFromRequest } from "@/lib/admin-session";
import {
  moderatorCanAccessEvent,
  moderatorCanAccessQuiz,
  moderatorCanEditSavedScores,
  moderatorCanSaveNewScores,
  moderatorCanViewSavedResult,
} from "@/lib/moderator-grants";

export function requireAdminSession(req: NextRequest): AdminSession | NextResponse {
  const session = getAdminSessionFromRequest(req);
  if (!session) {
    return NextResponse.json({ error: "Neautorizovaný prístup" }, { status: 401 });
  }
  return session;
}

export function requireOwnerSession(req: NextRequest): AdminSession | NextResponse {
  const session = requireAdminSession(req);
  if (session instanceof NextResponse) return session;
  if (session.role !== "owner") {
    return NextResponse.json({ error: "Nemáš oprávnenie na túto akciu." }, { status: 403 });
  }
  return session;
}

/** Moderátor nesmie dostať telefón majiteľa podniku. */
export function eventForSession(session: AdminSession, event: QuizEvent): QuizEvent {
  if (session.role === "owner") return event;
  const { ownerPhone: _phone, ...rest } = event;
  return rest;
}

export async function requireEventAccess(
  req: NextRequest,
  eventSlug: string
): Promise<AdminSession | NextResponse> {
  const session = requireAdminSession(req);
  if (session instanceof NextResponse) return session;
  if (session.role === "owner") return session;
  if (!(await moderatorCanAccessEvent(session.username, eventSlug))) {
    return NextResponse.json(
      { error: "Nemáš prístup k tejto udalosti." },
      { status: 403 }
    );
  }
  return session;
}

export async function requireQuizAccess(
  req: NextRequest,
  quizId: string
): Promise<AdminSession | NextResponse> {
  const session = requireAdminSession(req);
  if (session instanceof NextResponse) return session;
  if (session.role === "owner") return session;
  if (!(await moderatorCanAccessQuiz(session.username, quizId))) {
    return NextResponse.json(
      { error: "Nemáš prístup k tomuto kvízu." },
      { status: 403 }
    );
  }
  return session;
}

export async function requireQuizResultReadAccess(
  req: NextRequest,
  eventSlug: string,
  result: { savedBy?: string | null; libraryQuizId?: string | null }
): Promise<AdminSession | NextResponse> {
  const session = requireAdminSession(req);
  if (session instanceof NextResponse) return session;
  if (session.role === "owner") return session;
  if (!(await moderatorCanViewSavedResult(session.username, eventSlug, result))) {
    return NextResponse.json(
      { error: "Nemáš prístup k výsledkom tohto kvízu." },
      { status: 403 }
    );
  }
  return session;
}

export async function requireScoreCreateAccess(
  req: NextRequest,
  eventSlug: string
): Promise<AdminSession | NextResponse> {
  const session = requireAdminSession(req);
  if (session instanceof NextResponse) return session;
  if (session.role === "owner") return session;
  if (!(await moderatorCanSaveNewScores(session.username, eventSlug))) {
    return NextResponse.json(
      { error: "Nemáš právo ukladať výsledky na tejto udalosti." },
      { status: 403 }
    );
  }
  return session;
}

export async function requireScoreEditAccess(
  req: NextRequest,
  eventSlug: string,
  savedBy: string | undefined | null,
  savedAt: string | undefined | null
): Promise<AdminSession | NextResponse> {
  const session = requireAdminSession(req);
  if (session instanceof NextResponse) return session;
  if (session.role === "owner") return session;
  if (!(await moderatorCanEditSavedScores(session.username, eventSlug, savedBy, savedAt))) {
    return NextResponse.json(
      {
        error:
          "Môžeš upravovať len výsledkové tabuľky, ktoré si sama uložila po pridelení práv.",
      },
      { status: 403 }
    );
  }
  return session;
}

export function scoreSaverFields(session: AdminSession): { savedBy: string; savedAt: string } {
  return {
    savedBy: session.username,
    savedAt: new Date().toISOString(),
  };
}
