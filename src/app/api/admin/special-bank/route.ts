import { NextRequest, NextResponse } from "next/server";
import { requireOwnerSession } from "@/lib/admin-permissions";
import { normalizeLibraryQuiz, type QuizQuestionItem } from "@/lib/quiz-library";
import { readLibraryQuiz } from "@/lib/quiz-library-storage";
import { hydrateQuizMediaForPlayback } from "@/lib/quiz-media-resolve";
import { normalizeSpecialBankQuestion, type SpecialBankSource } from "@/lib/special-bank";
import {
  addStoredSpecialBankItems,
  readStoredSpecialBank,
  removeStoredSpecialBankItem,
  updateStoredSpecialBankItem,
} from "@/lib/special-bank-storage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_QUIZZES = 20;

function fail(error: unknown, fallback: string) {
  const message = error instanceof Error ? error.message : fallback;
  if (message === "NOT_FOUND") {
    return NextResponse.json({ error: "Otázka v špeciálnej banke už nie je." }, { status: 404 });
  }
  return NextResponse.json({ error: message }, { status: 500 });
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(req: NextRequest) {
  const owner = requireOwnerSession(req);
  if (owner instanceof NextResponse) return owner;
  try {
    return NextResponse.json({ items: await readStoredSpecialBank() });
  } catch (error) {
    return fail(error, "Špeciálnu banku sa nepodarilo načítať.");
  }
}

/** Kopíruje otázky do špeciálnej banky. Zdrojový kvíz sa iba číta. */
export async function POST(req: NextRequest) {
  const owner = requireOwnerSession(req);
  if (owner instanceof NextResponse) return owner;
  try {
    const body = await req.json().catch(() => null);
    let sources: SpecialBankSource[] = [];

    if (Array.isArray(body?.quizIds)) {
      const ids = Array.from(new Set((body.quizIds as unknown[]).map(text).filter(Boolean)));
      if (!ids.length || ids.length > MAX_QUIZZES) {
        return NextResponse.json({ error: `Vyber 1 až ${MAX_QUIZZES} kvízov naraz.` }, { status: 400 });
      }
      sources = await Promise.all(
        ids.map(async (id) => {
          const stored = await readLibraryQuiz(id);
          if (!stored) throw new Error("Niektorý z vybraných kvízov sa nenašiel.");
          const quiz = await hydrateQuizMediaForPlayback(normalizeLibraryQuiz(stored));
          return { quizId: quiz.id, quizTitle: quiz.title, questions: quiz.questions };
        })
      );
    } else if (text(body?.quizId) && Array.isArray(body?.questions)) {
      const questions = (body.questions as unknown[])
        .map(normalizeSpecialBankQuestion)
        .filter((q): q is QuizQuestionItem => q !== null);
      sources = [{ quizId: text(body.quizId), quizTitle: text(body.quizTitle), questions }];
    } else {
      return NextResponse.json({ error: "Chýbajú otázky na skopírovanie." }, { status: 400 });
    }

    const result = await addStoredSpecialBankItems(sources);
    return NextResponse.json({ ok: true, ...result });
  } catch (error) {
    return fail(error, "Kopírovanie do špeciálnej banky zlyhalo.");
  }
}

export async function PATCH(req: NextRequest) {
  const owner = requireOwnerSession(req);
  if (owner instanceof NextResponse) return owner;
  try {
    const body = await req.json().catch(() => null);
    const id = text(body?.id);
    if (!id) return NextResponse.json({ error: "Chýba id otázky." }, { status: 400 });
    const item = await updateStoredSpecialBankItem(id, body.question);
    return NextResponse.json({ ok: true, item });
  } catch (error) {
    return fail(error, "Úpravu sa nepodarilo uložiť.");
  }
}

export async function DELETE(req: NextRequest) {
  const owner = requireOwnerSession(req);
  if (owner instanceof NextResponse) return owner;
  const id = text(req.nextUrl.searchParams.get("id"));
  if (!id) return NextResponse.json({ error: "Chýba id otázky." }, { status: 400 });
  try {
    await removeStoredSpecialBankItem(id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return fail(error, "Vymazanie zlyhalo.");
  }
}
