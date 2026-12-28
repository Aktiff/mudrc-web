"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { BookOpen, Layers, MonitorPlay, Pencil, Plus, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import type { AdminRole } from "@/lib/admin-auth";
import { questionCountLabel, type QuizLibraryItem, type QuizQuestionItem, type QuizUsage } from "@/lib/quiz-library";
import { quizUsagePlaces } from "@/lib/quiz-library-usage";
import { quizPresentationHref } from "@/lib/quiz-result-library";
import { clearQuizDraft } from "@/lib/quiz-editor-draft";
import QuizAnswerKey from "@/components/QuizAnswerKey";
import OfflinePresentationDownloadButton from "@/components/OfflinePresentationDownloadButton";

type QuizListItem = QuizLibraryItem & {
  usageCount: number;
  usages: QuizUsage[];
  conflictingTeams: string[];
  isSafe: boolean;
  filledCount?: number;
};

type Props = {
  role?: AdminRole;
  username?: string;
  moderatorsByQuizId?: Record<string, string[]>;
};

export default function HotoveKvizyList({
  role = "owner",
  username = "owner",
  moderatorsByQuizId = {},
}: Props) {
  const isModerator = role === "moderator";
  const cacheKey = `mudrc-quiz-list:${role}:${username.toLowerCase()}`;

  const [quizzes, setQuizzes] = useState<QuizListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [actionQuizId, setActionQuizId] = useState<string | null>(null);
  const [listMessage, setListMessage] = useState<{ text: string; ok: boolean } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answerKeyQuizId, setAnswerKeyQuizId] = useState<string | null>(null);
  const [pdfQuizId, setPdfQuizId] = useState<string | null>(null);
  const [answerKey, setAnswerKey] = useState<{ title: string; questions: QuizQuestionItem[] } | null>(null);

  const loadQuizzes = useCallback(async () => {
    const res = await fetch(`/api/admin/quiz-library?_=${Date.now()}`, {
      cache: "no-store",
      credentials: "same-origin",
      signal: AbortSignal.timeout(20000),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(typeof data.error === "string" ? data.error : "Kvízy sa nepodarilo načítať.");
    }
    const next = (data.quizzes ?? []) as QuizListItem[];
    setQuizzes(next);
    setLoadError(null);
    try {
      sessionStorage.setItem(cacheKey, JSON.stringify(next));
    } catch {
      /* prehliadač môže odmietnuť zápis */
    }
  }, [cacheKey]);

  const loadAll = useCallback(async () => {
    try {
      const raw = sessionStorage.getItem(cacheKey);
      const parsed = raw ? (JSON.parse(raw) as QuizListItem[]) : [];
      if (Array.isArray(parsed) && parsed.length) setQuizzes(parsed);
    } catch {
      /* prázdna pamäť */
    }
    setLoading(true);
    setLoadError(null);
    let lastError = "Kvízy sa nepodarilo načítať.";
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await loadQuizzes();
        setLoading(false);
        return;
      } catch (error) {
        lastError = error instanceof Error ? error.message : lastError;
        if (attempt < 1) await new Promise((resolve) => setTimeout(resolve, 400));
      }
    }
    setLoadError(lastError);
    setLoading(false);
  }, [cacheKey, loadQuizzes]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const createQuiz = async () => {
    if (isModerator) return;
    const title = window.prompt("Názov nového kvízu:", "Nový kvíz");
    if (!title?.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const res = await fetch("/api/admin/quiz-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setCreateError(data.error ?? "Nepodarilo sa vytvoriť kvíz.");
        return;
      }
      window.location.href = `/admin/hotove-kvizy/${data.id}`;
    } catch {
      setCreateError("Sieťová chyba pri vytváraní kvízu.");
    } finally {
      setCreating(false);
    }
  };

  const openAnswers = async (quiz: QuizListItem) => {
    setAnswerKeyQuizId(quiz.id);
    setListMessage(null);
    try {
      const res = await fetch(`/api/admin/quiz-library/${quiz.id}?_=${Date.now()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setListMessage({ text: data.error ?? "Odpovede sa nepodarilo načítať.", ok: false });
        return;
      }
      setAnswerKey({
        title: typeof data.title === "string" ? data.title : quiz.title,
        questions: Array.isArray(data.questions) ? data.questions : [],
      });
    } catch {
      setListMessage({ text: "Odpovede sa nepodarilo načítať.", ok: false });
    } finally {
      setAnswerKeyQuizId(null);
    }
  };

  const exportPdf = async (quiz: QuizListItem) => {
    setPdfQuizId(quiz.id);
    setListMessage(null);
    try {
      const res = await fetch(`/api/admin/quiz-library/${quiz.id}?_=${Date.now()}`, {
        cache: "no-store",
        credentials: "same-origin",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setListMessage({ text: data.error ?? "Kvíz sa nepodarilo načítať.", ok: false });
        return;
      }
      const { downloadQuizPdf } = await import("@/lib/quiz-pdf");
      await downloadQuizPdf(
        typeof data.title === "string" ? data.title : quiz.title,
        Array.isArray(data.questions) ? data.questions : []
      );
      setListMessage({ text: "PDF je stiahnuté. Otázky sú v ňom ako obrázok, text sa nedá označiť.", ok: true });
    } catch (error) {
      setListMessage({ text: error instanceof Error ? error.message : "PDF sa nepodarilo vytvoriť.", ok: false });
    } finally {
      setPdfQuizId(null);
    }
  };

  const renameQuiz = async (quiz: QuizListItem) => {
    if (isModerator) return;
    const newTitle = window.prompt("Nový názov kvízu:", quiz.title);
    if (!newTitle?.trim() || newTitle.trim() === quiz.title) return;

    setActionQuizId(quiz.id);
    setListMessage(null);
    try {
      const res = await fetch(`/api/admin/quiz-library/${quiz.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: newTitle.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setListMessage({ text: data.error ?? "Premenovanie zlyhalo.", ok: false });
        return;
      }
      setListMessage({ text: `Kvíz premenovaný na „${newTitle.trim()}“.`, ok: true });
      await loadQuizzes();
    } catch {
      setListMessage({ text: "Sieťová chyba pri premenovaní.", ok: false });
    } finally {
      setActionQuizId(null);
    }
  };

  const deleteQuiz = async (quiz: QuizListItem) => {
    if (isModerator) return;
    if (!window.confirm(`Vymazať kvíz „${quiz.title}"?`)) return;
    if (!window.confirm("Naozaj natrvalo? Túto akciu nie je možné vrátiť.")) return;

    setActionQuizId(quiz.id);
    setListMessage(null);
    try {
      const res = await fetch(`/api/admin/quiz-library/${quiz.id}`, { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setListMessage({ text: data.error ?? "Vymazanie zlyhalo.", ok: false });
        return;
      }
      clearQuizDraft(quiz.id);
      const releasedCount = Array.isArray(data.releasedBankQuestionIds) ? data.releasedBankQuestionIds.length : 0;
      setListMessage({
        text:
          releasedCount > 0
            ? `Kvíz „${quiz.title}" bol vymazaný. ${releasedCount} otázok z banky je opäť k dispozícii.`
            : `Kvíz „${quiz.title}" bol vymazaný.`,
        ok: true,
      });
      await loadQuizzes();
    } catch {
      setListMessage({ text: "Sieťová chyba pri mazaní.", ok: false });
    } finally {
      setActionQuizId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-brand-muted text-sm">
            {loading
              ? "Načítavam…"
              : isModerator
                ? `Povolené kvízy: ${quizzes.length}`
                : `${quizzes.length} kvízov v knižnici`}
          </p>
          {createError && <p className="text-sm text-red-500 mt-1">{createError}</p>}
          {listMessage && (
            <p className={`text-sm mt-1 ${listMessage.ok ? "text-green-600" : "text-red-500"}`}>{listMessage.text}</p>
          )}
        </div>
        {!isModerator && (
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/admin/hotove-kvizy/banka"
              className="btn-outline text-sm py-2.5 px-5 inline-flex items-center gap-2"
            >
              <BookOpen className="w-4 h-4" />
              Banka otázok
            </Link>
            <button
              type="button"
              onClick={createQuiz}
              disabled={creating}
              className="btn-primary text-sm py-2.5 px-5 inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              {creating ? "Vytváram…" : "Nový kvíz"}
            </button>
          </div>
        )}
      </div>

      <div className="space-y-3">
        {quizzes.map((quiz) => {
          const assignedModerators = !isModerator ? (moderatorsByQuizId[quiz.id] ?? []) : [];
          return (
            <div
              key={quiz.id}
              className="bg-brand-card rounded-2xl border border-brand-border px-6 py-5 flex flex-col sm:flex-row sm:items-center gap-4 sm:justify-between"
            >
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-brand-tint flex items-center justify-center shrink-0">
                  <MonitorPlay className="w-5 h-5 text-brand-orange" />
                </div>
                <div className="min-w-0">
                  {isModerator ? (
                    <a
                      href={quizPresentationHref(quiz.id)}
                      className="font-semibold text-brand-text hover:text-brand-orange-readable transition-colors"
                    >
                      {quiz.title}
                    </a>
                  ) : (
                    <a
                      href={`/admin/hotove-kvizy/${quiz.id}`}
                      className="font-semibold text-brand-text hover:text-brand-orange-readable transition-colors"
                    >
                      {quiz.title}
                    </a>
                  )}
                  {quiz.notes && <p className="text-brand-muted text-sm mt-0.5">{quiz.notes}</p>}
                  <div className="flex flex-wrap items-center gap-2 mt-2 text-xs">
                    <span className="font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1 bg-brand-surface text-brand-muted border border-brand-border">
                      <Layers className="w-3 h-3" />
                      {questionCountLabel(quiz.filledCount ?? 0)}
                    </span>
                    {!isModerator && assignedModerators.length > 0 && (
                      <Link
                        href="/admin/moderatori"
                        className="font-semibold px-2.5 py-1 rounded-full inline-flex items-center gap-1 bg-brand-tint text-brand-orange-readable hover:underline"
                      >
                        <ShieldCheck className="w-3 h-3" />
                        Moderátori: {assignedModerators.join(", ")}
                      </Link>
                    )}
                    {!quiz.usages?.length && (
                      <span className="text-brand-muted">
                        {isModerator ? "V tvojich podnikoch ešte nepoužitý" : "Ešte nepoužitý"}
                      </span>
                    )}
                  </div>
                  {quiz.usages?.length > 0 && (
                    <p className="text-sm mt-2">
                      {quizUsagePlaces(quiz.usages).map((place, index, places) => (
                        <span key={place.href}>
                          <a
                            href={place.href}
                            className="text-brand-text underline decoration-brand-border underline-offset-2 hover:text-brand-orange-readable"
                          >
                            {place.label}
                          </a>
                          {index < places.length - 1 ? ", " : ""}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!isModerator && (
                  <a
                    href={`/admin/hotove-kvizy/${quiz.id}`}
                    className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-brand-border text-brand-text hover:border-brand-orange hover:text-brand-orange-readable transition-colors"
                  >
                    <Pencil className="w-4 h-4" />
                    Otvoriť
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void openAnswers(quiz)}
                  disabled={answerKeyQuizId === quiz.id}
                  className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-brand-border text-brand-text hover:border-brand-orange hover:text-brand-orange-readable transition-colors disabled:opacity-50"
                >
                  {answerKeyQuizId === quiz.id ? "Načítavam…" : "Správne odpovede"}
                </button>
                <button
                  type="button"
                  onClick={() => void exportPdf(quiz)}
                  disabled={pdfQuizId === quiz.id}
                  title="Stiahne celý kvíz ako PDF, v ktorom sa otázky nedajú označiť ani skopírovať"
                  className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-brand-border text-brand-text hover:border-brand-orange hover:text-brand-orange-readable transition-colors disabled:opacity-50"
                >
                  {pdfQuizId === quiz.id ? "Pripravujem PDF…" : "PDF"}
                </button>
                {(["pc", "mobil"] as const).map((device) => (
                  <a
                    key={device}
                    href={quizPresentationHref(quiz.id, { device })}
                    aria-disabled={!quiz.questions?.length}
                    className={`inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl transition-colors ${
                      quiz.questions?.length
                        ? "bg-brand-orange text-brand-btn-fg hover:opacity-90"
                        : "bg-brand-surface text-brand-muted border border-brand-border pointer-events-none opacity-60"
                    }`}
                  >
                    {device === "pc" ? <MonitorPlay className="w-4 h-4" /> : <Smartphone className="w-4 h-4" />}
                    {device === "pc" ? "Prezentácia PC" : "Prezentácia Mobil"}
                  </a>
                ))}
                {quiz.questions?.length ? (
                  <OfflinePresentationDownloadButton
                    quizId={quiz.id}
                    className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-brand-border text-brand-text hover:border-brand-orange hover:text-brand-orange-readable transition-colors disabled:opacity-50"
                  />
                ) : null}
                {!isModerator && (
                  <>
                    <button
                      type="button"
                      onClick={() => renameQuiz(quiz)}
                      disabled={actionQuizId === quiz.id}
                      className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-brand-border text-brand-text hover:border-brand-orange hover:text-brand-orange-readable transition-colors disabled:opacity-50"
                    >
                      Premenovať
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteQuiz(quiz)}
                      disabled={actionQuizId === quiz.id}
                      className="inline-flex items-center gap-2 text-sm font-semibold px-4 py-2 rounded-xl border border-red-200 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors disabled:opacity-50"
                    >
                      <Trash2 className="w-4 h-4" />
                      Vymazať
                    </button>
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {!loading && loadError && quizzes.length === 0 && (
        <div className="bg-brand-card rounded-2xl border border-brand-border px-6 py-10 text-center space-y-3">
          <p className="text-red-500 text-sm">{loadError}</p>
          <button type="button" onClick={() => void loadAll()} className="btn-primary text-sm py-2.5 px-5">
            Načítať znova
          </button>
        </div>
      )}

      {!loading && !loadError && quizzes.length === 0 && (
        <div className="bg-brand-card rounded-2xl border border-brand-border px-6 py-10 text-center text-brand-muted">
          {isModerator
            ? "Zatiaľ nemáš pridelené žiadne kvízy. Majiteľ ti ich môže povoliť v administrácii."
            : "Zatiaľ nemáš žiadne kvízy. Vytvor prvý kliknutím na „Nový kvíz“."}
        </div>
      )}
      {answerKey ? (
        <QuizAnswerKey title={answerKey.title} questions={answerKey.questions} onClose={() => setAnswerKey(null)} />
      ) : null}
    </div>
  );
}
