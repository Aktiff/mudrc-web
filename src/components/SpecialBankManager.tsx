"use client";

import { useCallback, useMemo, useState, useEffect } from "react";
import { CopyPlus, Plus } from "lucide-react";
import SpecialBankPanel from "@/components/SpecialBankPanel";
import { questionCountLabel } from "@/lib/quiz-library";
import { specialBankAddMessage, type SpecialBankItem } from "@/lib/special-bank";
import { copyQuizzesToSpecialBank, fetchSpecialBank } from "@/lib/special-bank-client";

type QuizRow = { id: string; title: string; filledCount?: number; usageCount?: number };

export default function SpecialBankManager() {
  const [items, setItems] = useState<SpecialBankItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [quizzes, setQuizzes] = useState<QuizRow[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      setItems(await fetchSpecialBank());
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "Špeciálnu banku sa nepodarilo načítať.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    fetch(`/api/admin/quiz-library?_=${Date.now()}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { quizzes?: QuizRow[] };
        setQuizzes((data.quizzes ?? []).filter((quiz) => (quiz.filledCount ?? 0) > 0));
      })
      .catch(() => setMsg({ text: "Zoznam kvízov sa nepodarilo načítať.", ok: false }));
  }, [load]);

  const copied = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of items) counts.set(item.sourceQuizId, (counts.get(item.sourceQuizId) ?? 0) + 1);
    return counts;
  }, [items]);

  const copy = async () => {
    setBusy(true);
    setMsg(null);
    const total = { added: [] as SpecialBankItem[], duplicates: 0 };
    const done: string[] = [];
    try {
      for (let i = 0; i < selected.length; i += 5) {
        const batch = selected.slice(i, i + 5);
        const result = await copyQuizzesToSpecialBank(batch);
        total.added.push(...result.added);
        total.duplicates += result.duplicates;
        done.push(...batch);
        setItems((prev) => [...result.added, ...prev]);
      }
      setMsg({ text: specialBankAddMessage(total), ok: true });
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Kopírovanie zlyhalo.";
      setMsg({ text: done.length ? `${reason} Skopírované pred chybou: ${questionCountLabel(total.added.length)}.` : reason, ok: false });
    } finally {
      setSelected((prev) => prev.filter((id) => !done.includes(id)));
      setBusy(false);
    }
  };

  const createQuiz = async () => {
    const title = window.prompt("Názov nového kvízu:", "Nový kvíz");
    if (!title?.trim()) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/quiz-library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? "Nepodarilo sa vytvoriť kvíz.");
      window.location.href = `/admin/hotove-kvizy/${data.id}?banka=specialna`;
    } catch (err) {
      setMsg({ text: err instanceof Error ? err.message : "Nepodarilo sa vytvoriť kvíz.", ok: false });
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 min-w-0">
      <div className="bg-brand-card border border-brand-border rounded-2xl p-4 sm:p-5 space-y-3">
        <div>
          <h2 className="font-semibold text-brand-text text-sm">Skopírovať otázky a ukážky z kvízov</h2>
          <p className="text-xs text-brand-muted mt-0.5">Označ kvízy. Otázky, ktoré tu už sú, sa preskočia.</p>
        </div>
        {quizzes.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-56 overflow-y-auto">
            {quizzes.map((quiz) => (
              <label key={quiz.id} className="flex items-start gap-2 rounded-lg border border-brand-border px-2.5 py-2 text-sm cursor-pointer min-w-0">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selected.includes(quiz.id)}
                  onChange={(e) => setSelected((prev) => (e.target.checked ? [...prev, quiz.id] : prev.filter((id) => id !== quiz.id)))}
                />
                <span className="min-w-0">
                  <span className="block text-brand-text break-words">{quiz.title}</span>
                  <span className="block text-xs text-brand-muted">
                    {questionCountLabel(quiz.filledCount ?? 0)}
                    {quiz.usageCount ? ` · hraný ${quiz.usageCount}×` : ""}
                    {copied.get(quiz.id) ? ` · tu ${copied.get(quiz.id)}` : ""}
                  </span>
                </span>
              </label>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy || !selected.length} onClick={() => void copy()} className="btn-primary text-sm py-2.5 px-4 disabled:opacity-50">
            <CopyPlus className="w-4 h-4" />
            Skopírovať z vybraných{selected.length ? ` (${selected.length})` : ""}
          </button>
          <button type="button" disabled={busy} onClick={() => void createQuiz()} className="btn-outline text-sm py-2.5 px-4 disabled:opacity-50">
            <Plus className="w-4 h-4" />
            Nový kvíz zo špeciálnej banky
          </button>
        </div>
        {msg && <p role="status" className={`text-sm ${msg.ok ? "text-green-600" : "text-red-500"}`}>{msg.text}</p>}
      </div>
      <SpecialBankPanel items={items} loading={loading} loadError={loadError} onReload={() => void load()} onItemsChange={setItems} />
    </div>
  );
}
