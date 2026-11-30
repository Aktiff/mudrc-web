import { NextRequest, NextResponse } from "next/server";
import { requireOwnerSession, requireQuizAccess } from "@/lib/admin-permissions";
import { revokeQuizGrantsForDeletedQuiz } from "@/lib/moderator-grants";
import { deleteLibraryQuiz, readLibraryQuiz, saveLibraryQuiz } from "@/lib/quiz-library-storage";
import { collectUsedBankQuestionIdsFromQuiz, normalizeLibraryQuiz } from "@/lib/quiz-library";
import { hydrateQuizMediaForPlayback } from "@/lib/quiz-media-resolve";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: { id: string } };

export async function GET(req: NextRequest, { params }: RouteContext) {
  const sessionOrRes = await requireQuizAccess(req, params.id);
  if (sessionOrRes instanceof NextResponse) return sessionOrRes;

  try {
    const quiz = await readLibraryQuiz(params.id);
    if (!quiz) return NextResponse.json({ error: "Kvíz nenájdený" }, { status: 404 });

    const normalized = normalizeLibraryQuiz(quiz);
    const hydrated = await hydrateQuizMediaForPlayback(normalized);
    return NextResponse.json(hydrated);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Nepodarilo sa načítať kvíz.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest, { params }: RouteContext) {
  const ownerOrRes = requireOwnerSession(req);
  if (ownerOrRes instanceof NextResponse) return ownerOrRes;

  try {
    const body = await req.json();
    const saved = await saveLibraryQuiz({ ...body, id: params.id });
    return NextResponse.json(saved);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Nepodarilo sa uložiť kvíz.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest, { params }: RouteContext) {
  const ownerOrRes = requireOwnerSession(req);
  if (ownerOrRes instanceof NextResponse) return ownerOrRes;

  try {
    const existing = await readLibraryQuiz(params.id);
    if (!existing) return NextResponse.json({ error: "Kvíz nenájdený" }, { status: 404 });

    const releasedBankQuestionIds = collectUsedBankQuestionIdsFromQuiz(existing);
    const removed = await deleteLibraryQuiz(params.id);
    if (!removed) return NextResponse.json({ error: "Kvíz nenájdený" }, { status: 404 });
    await revokeQuizGrantsForDeletedQuiz(params.id).catch((error) => {
      console.error("revokeQuizGrantsForDeletedQuiz failed:", error);
    });
    return NextResponse.json({ ok: true, releasedBankQuestionIds });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Nepodarilo sa zmazať kvíz.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
