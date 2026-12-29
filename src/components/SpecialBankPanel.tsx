"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Pencil, Recycle, Shuffle, Trash2 } from "lucide-react";
import EditSpecialBankItemDialog from "@/components/EditSpecialBankItemDialog";
import MathText from "@/components/MathText";
import { VolumeAudio, VolumeVideo } from "@/components/VolumeMedia";
import { playbackMediaSrc } from "@/lib/media-url";
import { isQuizQuestionFilled, questionCountLabel, type QuizQuestionItem } from "@/lib/quiz-library";
import { findCorrectOptionIndexes, matchPairsFromQuiz, optionLetter, orderItemsFromAnswer } from "@/lib/quiz-question-options";
import { collectTagsFromQuestions, topicTagsForDisplay } from "@/lib/quiz-question-tags";
import { displayQuestionNumber, sortQuizQuestions } from "@/lib/quiz-template";
import {
  isSpecialBankSong,
  SPECIAL_BANK_APPEND,
  SPECIAL_BANK_PAGE,
  specialBankCategory,
  specialBankSampleLabel,
  type SpecialBankCategory,
  type SpecialBankItem,
} from "@/lib/special-bank";
import { removeSpecialBankItem } from "@/lib/special-bank-client";

type Filter = "all" | SpecialBankCategory;
const PAGE_SIZE = 30;
const FILTERS: Array<[Filter, string]> = [
  ["all", "Všetko"],
  ["text", "Otázky bez fotky"],
  ["photo", "Otázky s fotkou"],
  ["audio", "Zvukové ukážky"],
  ["video", "Video"],
];

type InsertTarget = {
  roundQuestions: QuizQuestionItem[];
  openRound: number;
  /** ID položiek špeciálnej banky, ktoré už sú v otvorenom kvíze. */
  inQuizIds: Set<string>;
  onInsert: (item: SpecialBankItem, targetId: string) => void;
};

type Props = {
  items: SpecialBankItem[];
  loading: boolean;
  loadError: string;
  onReload: () => void;
  onItemsChange: (update: (items: SpecialBankItem[]) => SpecialBankItem[]) => void;
  insert?: InsertTarget;
};

const fold = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

const CORRECT = "text-xs px-2 py-1.5 rounded-md border border-green-500/50 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-200 font-semibold leading-snug break-words";
const BADGE = "text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-200 dark:border-emerald-800";

function Answers({ q }: { q: QuizQuestionItem }) {
  const options = q.options ?? [];
  if (q.isMatchQuestion) {
    const pairs = matchPairsFromQuiz(options, q.matchRight ?? [], q.answer);
    if (pairs.length) {
      return (
        <ul className="space-y-1">
          {pairs.map((pair, i) => (
            <li key={i} className={CORRECT}>
              <MathText text={pair.left} /> → <MathText text={pair.right} />
            </li>
          ))}
        </ul>
      );
    }
  } else if (q.isOrderQuestion) {
    const ordered = orderItemsFromAnswer(q.answer);
    if (ordered.length) {
      return (
        <ol className="space-y-1">
          {ordered.map((entry, i) => (
            <li key={i} className={CORRECT}>
              <span className="font-mono opacity-60 mr-1">{i + 1}.</span>
              <MathText text={entry} />
            </li>
          ))}
        </ol>
      );
    }
  }
  const correct = q.isMatchQuestion || q.isOrderQuestion ? [] : findCorrectOptionIndexes(options, q.answer);
  return (
    <div className="space-y-1">
      {options.length > 0 && !q.isMatchQuestion && !q.isOrderQuestion && (
        <ul className="space-y-1">
          {options.map((option, i) => (
            <li key={i} className={correct.includes(i) ? CORRECT : "text-xs px-2 py-1.5 rounded-md border border-brand-border text-brand-text bg-brand-card leading-snug break-words"}>
              <span className="font-mono opacity-60 mr-1">{optionLetter(i)})</span>
              <MathText text={option} />
            </li>
          ))}
        </ul>
      )}
      {!correct.length && q.answer.trim() && (
        <p className={CORRECT}>
          Správna odpoveď: <MathText text={q.answer} />
        </p>
      )}
    </div>
  );
}

export default function SpecialBankPanel({ items, loading, loadError, onReload, onItemsChange, insert }: Props) {
  const [filter, setFilter] = useState<Filter>("all");
  const [source, setSource] = useState("");
  const [tag, setTag] = useState("");
  const [search, setSearch] = useState("");
  const [hideInQuiz, setHideInQuiz] = useState(true);
  const [order, setOrder] = useState<Map<string, number> | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<SpecialBankItem | null>(null);
  const [notice, setNotice] = useState<{ text: string; ok: boolean } | null>(null);

  const inQuizIds = insert?.inQuizIds;
  const inQuizCount = inQuizIds ? items.filter((item) => inQuizIds.has(item.id)).length : 0;

  const sources = useMemo(() => {
    const map = new Map<string, { title: string; count: number }>();
    for (const item of items) {
      const row = map.get(item.sourceQuizId);
      if (row) row.count += 1;
      else map.set(item.sourceQuizId, { title: item.sourceQuizTitle || "Bez názvu", count: 1 });
    }
    return Array.from(map.entries());
  }, [items]);
  const tags = useMemo(() => topicTagsForDisplay(collectTagsFromQuestions(items.map((item) => item.question))), [items]);

  const activeSource = sources.some(([id]) => id === source) ? source : "";
  const activeTag = tags.includes(tag) ? tag : "";

  const scoped = useMemo(() => {
    const needle = fold(search.trim());
    return items.filter((item) => {
      const q = item.question;
      if (hideInQuiz && inQuizIds?.has(item.id)) return false;
      if (activeSource && item.sourceQuizId !== activeSource) return false;
      if (activeTag && !q.tags?.includes(activeTag)) return false;
      if (!needle) return true;
      return fold([q.body, q.answer, q.mediaLabel, q.musicArtist, q.musicTitle, q.hostNote, ...(q.options ?? []), ...(q.tags ?? [])].join(" ")).includes(needle);
    });
  }, [items, hideInQuiz, inQuizIds, activeSource, activeTag, search]);

  const counts = useMemo(() => {
    const out: Record<Filter, number> = { all: scoped.length, text: 0, photo: 0, audio: 0, video: 0 };
    for (const item of scoped) out[specialBankCategory(item.question)] += 1;
    return out;
  }, [scoped]);

  const listed = useMemo(() => {
    const list = filter === "all" ? scoped : scoped.filter((item) => specialBankCategory(item.question) === filter);
    if (!order) return list;
    return [...list].sort((a, b) => (order.get(a.id) ?? 2) - (order.get(b.id) ?? 2));
  }, [scoped, filter, order]);

  const slots = useMemo(() => sortQuizQuestions(insert?.roundQuestions ?? []), [insert?.roundQuestions]);
  const defaultTarget = slots.find((q) => !isQuizQuestionFilled(q))?.id ?? SPECIAL_BANK_APPEND;
  const targetFor = (id: string) => {
    const chosen = targets[id];
    return chosen && (chosen === SPECIAL_BANK_APPEND || slots.some((q) => q.id === chosen)) ? chosen : defaultTarget;
  };

  const change = <T,>(setter: (value: T) => void) => (value: T) => {
    setter(value);
    setLimit(PAGE_SIZE);
  };

  const handleInsert = (item: SpecialBankItem) => {
    if (!insert) return;
    const targetId = targetFor(item.id);
    const slot = slots.find((q) => q.id === targetId);
    if (slot && isQuizQuestionFilled(slot) && !window.confirm(`Otázka ${displayQuestionNumber(slot)} je obsadená. Nahradiť ju?`)) return;
    insert.onInsert(item, targetId);
    setTargets((prev) => {
      const next = { ...prev };
      delete next[item.id];
      return next;
    });
    setNotice({
      text: `Vložené do kola ${insert.openRound} ako otázka ${slot ? displayQuestionNumber(slot) : slots.length + 1}. V špeciálnej banke ostáva.`,
      ok: true,
    });
  };

  const remove = async (item: SpecialBankItem) => {
    if (!window.confirm("Vymazať túto kópiu zo špeciálnej banky? Kvízy, v ktorých je, sa nezmenia.")) return;
    try {
      await removeSpecialBankItem(item.id);
      onItemsChange((prev) => prev.filter((row) => row.id !== item.id));
      setNotice({ text: "Kópia je zo špeciálnej banky vymazaná.", ok: true });
    } catch (err) {
      setNotice({ text: err instanceof Error ? err.message : "Vymazanie zlyhalo.", ok: false });
    }
  };

  return (
    <div data-testid="special-bank-panel" className="bg-brand-card border-2 border-emerald-600/50 rounded-2xl flex flex-col min-w-0 max-w-full h-full min-h-0 overflow-hidden [@media(max-height:760px)]:overflow-y-auto">
      <div className="px-4 py-4 sm:px-6 border-b border-brand-border shrink-0 space-y-3">
        <div className="flex flex-wrap items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-emerald-600/15 flex items-center justify-center shrink-0">
            <Recycle className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-brand-text text-sm leading-snug">Špeciálna banka</p>
            <p className="text-brand-muted text-xs mt-0.5 leading-relaxed">
              {questionCountLabel(items.length)} · po vložení tu ostávajú
              {insert && (
                <>
                  {" · "}
                  <Link href={SPECIAL_BANK_PAGE} target="_blank" className="underline hover:text-brand-orange-readable">Otvoriť celú</Link>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            disabled={listed.length < 2}
            onClick={() => setOrder(new Map(items.map((item) => [item.id, Math.random()])))}
            className="btn-outline text-xs py-2 px-2.5 gap-1.5 shrink-0 disabled:opacity-40"
          >
            <Shuffle className="w-3.5 h-3.5" />
            <span className="sr-only sm:not-sr-only">Premiešať</span>
          </button>
        </div>

        {items.length > 0 && (
          <>
            <div className="flex flex-wrap gap-1.5">
              {FILTERS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  aria-pressed={filter === key}
                  onClick={() => change(setFilter)(key)}
                  className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${
                    filter === key ? "bg-emerald-700 text-white border-emerald-700" : "border-brand-border text-brand-muted hover:border-emerald-600"
                  }`}
                >
                  {label} ({counts[key]})
                </button>
              ))}
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <input aria-label="Hľadať v špeciálnej banke" className="input text-xs py-2 min-w-0 col-span-2 sm:col-span-1" placeholder="Hľadať…" value={search} onChange={(e) => change(setSearch)(e.target.value)} />
              <select aria-label="Zdrojový kvíz" className="input text-xs py-2 min-w-0" value={activeSource} onChange={(e) => change(setSource)(e.target.value)}>
                <option value="">Všetky kvízy</option>
                {sources.map(([id, row]) => (
                  <option key={id} value={id}>{row.title} ({row.count})</option>
                ))}
              </select>
              <select aria-label="Tag" className="input text-xs py-2 min-w-0" value={activeTag} onChange={(e) => change(setTag)(e.target.value)}>
                <option value="">Všetky tagy</option>
                {tags.map((t) => (
                  <option key={t} value={t}>{t}</option>
                ))}
              </select>
            </div>
            {insert && inQuizCount > 0 && (
              <label className="flex items-center gap-2 text-xs text-brand-muted cursor-pointer">
                <input type="checkbox" checked={hideInQuiz} onChange={(e) => setHideInQuiz(e.target.checked)} />
                Skryť otázky, ktoré už sú v tomto kvíze ({inQuizCount})
              </label>
            )}
          </>
        )}
        {notice && <p role="status" className={`text-xs ${notice.ok ? "text-green-600" : "text-red-500"}`}>{notice.text}</p>}
      </div>

      <div className={`flex-1 px-4 py-4 sm:px-6 space-y-3 min-h-0 ${insert ? "lg:overflow-y-auto lg:overscroll-y-contain [@media(max-height:760px)]:flex-none [@media(max-height:760px)]:overflow-visible" : ""}`}>
        {loadError ? (
          <div className="text-center py-8 space-y-3">
            <p className="text-sm text-red-500">{loadError}</p>
            <button type="button" onClick={onReload} className="btn-outline text-xs py-2 px-4">Načítať znova</button>
          </div>
        ) : loading && !items.length ? (
          <p className="text-brand-muted text-sm text-center py-8">Načítavam…</p>
        ) : !items.length ? (
          <p className="text-brand-muted text-sm text-center py-8 leading-relaxed">
            Špeciálna banka je prázdna.{" "}
            {insert
              ? "V starom kvíze klikni na „Celý kvíz do špeciálnej banky“ alebo pri otázke na „Do špeciálnej banky“."
              : "Vyber vyššie staré kvízy a skopíruj z nich otázky."}
          </p>
        ) : !listed.length ? (
          <p className="text-brand-muted text-sm text-center py-8">Tomuto filtru nevyhovuje žiadna otázka.</p>
        ) : (
          <div className={insert ? "space-y-3" : "grid grid-cols-1 lg:grid-cols-2 gap-3 items-start"}>
            {listed.slice(0, limit).map((item) => {
              const q = item.question;
              const category = specialBankCategory(q);
              const sample = category === "audio" || category === "video";
              const inQuiz = inQuizIds?.has(item.id) ?? false;
              const displayTags = topicTagsForDisplay(q.tags);
              const badge =
                category === "audio" ? (isSpecialBankSong(q) ? "hudba" : "zvuk")
                : category === "video" ? "video"
                : q.isMatchQuestion ? "priraď"
                : q.isOrderQuestion ? "usporiadaj"
                : q.options?.length ? "A–F" : "otvorená";
              return (
                <div key={item.id} data-testid="special-bank-item" className="rounded-xl border border-brand-border bg-brand-surface/50 p-3 space-y-2.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={BADGE}>{badge}</span>
                    {category === "photo" && <span className={BADGE}>foto otázka</span>}
                    <span className="text-[11px] text-brand-muted break-words min-w-0">
                      {item.sourceQuizTitle}
                      {item.sourceRound ? ` · kolo ${item.sourceRound}` : ""}
                      {item.sourceNumber ? `, ot. ${item.sourceNumber}` : ""}
                    </span>
                  </div>
                  {sample && <p className="text-sm font-semibold text-brand-text break-words"><MathText text={specialBankSampleLabel(q)} /></p>}
                  {q.body && (
                    <MathText as="p" text={q.body} className={`text-sm leading-snug break-words ${sample ? "text-brand-muted" : "font-semibold text-brand-text"}`} />
                  )}
                  {displayTags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {displayTags.map((t) => (
                        <span key={t} className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full border border-brand-border bg-brand-card text-brand-muted">{t}</span>
                      ))}
                    </div>
                  )}
                  {q.imageUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={playbackMediaSrc(q.imageUrl)} alt="Obrázok k otázke" loading="lazy" className="max-h-40 max-w-full rounded-lg border border-brand-border object-contain" />
                  )}
                  {q.audioUrl && <VolumeAudio hint controls src={playbackMediaSrc(q.audioUrl)} className="w-full max-w-md" preload="none" />}
                  {q.videoUrl && <VolumeVideo hint controls playsInline src={playbackMediaSrc(q.videoUrl)} className="w-full max-w-md rounded-lg border border-brand-border" preload="none" />}
                  {!(sample && !q.options?.length && q.answer.trim() === specialBankSampleLabel(q)) && <Answers q={q} />}
                  {q.hostNote && (
                    <p className="text-xs text-brand-muted leading-relaxed bg-brand-warm border border-brand-border rounded-lg px-2.5 py-2 break-words">
                      <span className="font-semibold text-brand-text">Info: </span>
                      {q.hostNote}
                    </p>
                  )}
                  {insert && (inQuiz ? (
                    <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Už je v tomto kvíze</p>
                  ) : (
                    <div className="flex gap-2">
                      <select aria-label="Kam vložiť" className="input text-xs py-2 flex-1 min-w-0" value={targetFor(item.id)} onChange={(e) => setTargets((prev) => ({ ...prev, [item.id]: e.target.value }))}>
                        {slots.map((slot) => (
                          <option key={slot.id} value={slot.id}>
                            Ot. {displayQuestionNumber(slot)} · {isQuizQuestionFilled(slot) ? "obsadená" : "prázdna"}
                          </option>
                        ))}
                        <option value={SPECIAL_BANK_APPEND}>Nová otázka na konci kola</option>
                      </select>
                      <button type="button" onClick={() => handleInsert(item)} className="btn-primary text-xs py-2 px-3 shrink-0">Vložiť</button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => setEditing(item)} className="btn-outline text-xs py-1.5 px-2 gap-1">
                      <Pencil className="w-3 h-3" /> Upraviť
                    </button>
                    <button type="button" onClick={() => void remove(item)} className="btn-outline text-xs py-1.5 px-2 gap-1 text-red-600 border-red-200">
                      <Trash2 className="w-3 h-3" /> Vymazať
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        {!loadError && listed.length > limit && (
          <div className="flex justify-center pt-2">
            <button type="button" onClick={() => setLimit((n) => n + PAGE_SIZE)} className="btn-outline text-xs py-2 px-4">
              Zobraziť ďalšie ({listed.length - limit})
            </button>
          </div>
        )}
      </div>

      {editing &&
        createPortal(
          <EditSpecialBankItemDialog
            key={editing.id}
            item={editing}
            onClose={() => setEditing(null)}
            onSaved={(saved) => {
              onItemsChange((prev) => prev.map((row) => (row.id === saved.id ? saved : row)));
              setNotice({ text: "Kópia v špeciálnej banke je uložená.", ok: true });
            }}
          />,
          document.body
        )}
    </div>
  );
}
