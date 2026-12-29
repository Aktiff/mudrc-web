"use client";

import { useState } from "react";
import { X } from "lucide-react";
import AudioUrlField from "@/components/admin/AudioUrlField";
import ImageUrlField from "@/components/admin/ImageUrlField";
import VideoUrlField from "@/components/admin/VideoUrlField";
import MatchPairFields from "@/components/MatchPairFields";
import { MathFieldAssist } from "@/components/MathEditorHint";
import OrderItemFields from "@/components/OrderItemFields";
import TagSuggestInput from "@/components/TagSuggestInput";
import type { QuizQuestionItem } from "@/lib/quiz-library";
import {
  findCorrectOptionIndexes,
  formatChoiceAnswer,
  formatOrderAnswer,
  matchDraftFromColumns,
  matchPairsFromQuiz,
  optionLetter,
  orderItemsFromAnswer,
  shuffleMatchPairs,
  shuffleOrderItems,
  validateMatchDraft,
} from "@/lib/quiz-question-options";
import { formatTagsInput, parseTagsInput } from "@/lib/quiz-question-tags";
import type { SpecialBankItem } from "@/lib/special-bank";
import { updateSpecialBankItem } from "@/lib/special-bank-client";

type Props = {
  item: SpecialBankItem;
  onClose: () => void;
  onSaved: (item: SpecialBankItem) => void;
};

function editMode(q: QuizQuestionItem): "choice" | "order" | "match" | "text" {
  if (q.isMatchQuestion) return "match";
  if (q.isOrderQuestion) return "order";
  const options = q.options ?? [];
  // Staršiu odpoveď, ktorá nesedí na žiadnu možnosť, necháme ako voľný text.
  if (q.kind === "normal" && options.length && findCorrectOptionIndexes(options, q.answer).length) return "choice";
  return "text";
}

export default function EditSpecialBankItemDialog({ item, onClose, onSaved }: Props) {
  const original = item.question;
  const mode = editMode(original);
  const [draft, setDraft] = useState<QuizQuestionItem>(original);
  const [tagsText, setTagsText] = useState(formatTagsInput(original.tags));
  const [options, setOptions] = useState(() => Array.from({ length: 6 }, (_, i) => original.options?.[i] ?? ""));
  const [checks, setChecks] = useState(() => findCorrectOptionIndexes(original.options ?? [], original.answer));
  const [orderItems, setOrderItems] = useState(() => orderItemsFromAnswer(original.answer));
  const [match, setMatch] = useState(() => {
    const pairs = matchPairsFromQuiz(original.options ?? [], original.matchRight ?? [], original.answer);
    return matchDraftFromColumns(pairs.map((p) => p.left), pairs.map((p) => p.right));
  });
  const [answersTouched, setAnswersTouched] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const patch = (next: Partial<QuizQuestionItem>) => setDraft((prev) => ({ ...prev, ...next }));
  const isAudio = original.kind === "music" || original.kind === "sound" || Boolean(original.audioUrl);
  const isVideo = original.kind === "video" || Boolean(original.videoUrl);
  const showImage = Boolean(original.imageUrl) || (original.kind === "normal" && !isAudio && !isVideo);

  const answerPatch = (): Partial<QuizQuestionItem> | string => {
    if (!answersTouched) return {};
    if (mode === "choice") {
      const answer = formatChoiceAnswer(options, checks);
      if (options.filter((o) => o.trim()).length < 2) return "Zadaj aspoň dve možnosti.";
      if (!answer) return "Zaškrtni aspoň jednu vyplnenú správnu možnosť.";
      return { options: options.map((o) => o.trim()).filter(Boolean), answer };
    }
    if (mode === "order") {
      const filled = orderItems.map((o) => o.trim()).filter(Boolean);
      if (filled.length < 2) return "Zadaj aspoň dve položky v správnom poradí.";
      return { answer: formatOrderAnswer(filled), options: shuffleOrderItems(filled) };
    }
    if (mode === "match") {
      const checked = validateMatchDraft(match.left, match.right, match.assign);
      if (checked.error || checked.pairs.length < 2) return checked.error || "Zadaj aspoň dve dvojice.";
      const mixed = shuffleMatchPairs(checked.pairs.map((p) => p.left), checked.pairs.map((p) => p.right));
      return { options: mixed.left, matchRight: mixed.right, answer: mixed.answer };
    }
    return {};
  };

  const save = async () => {
    const answers = answerPatch();
    if (typeof answers === "string") {
      setError(answers);
      return;
    }
    const next: QuizQuestionItem = { ...draft, ...answers, tags: parseTagsInput(tagsText) };
    if (next.imageUrl?.trim() && !original.imageUrl) {
      next.imageDuringQuestion = true;
      next.imageOnAnswerSlide = true;
    }
    if (next.answer !== original.answer && (original.musicArtist || original.musicTitle)) {
      next.musicArtist = undefined;
      next.musicTitle = undefined;
    }
    setSaving(true);
    setError("");
    try {
      onSaved(await updateSpecialBankItem(item.id, next));
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Úpravu sa nepodarilo uložiť.");
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-3 sm:p-4 bg-black/50 backdrop-blur-sm" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Upraviť kópiu v špeciálnej banke"
        className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-brand-border bg-brand-card shadow-2xl p-4 sm:p-6 space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <button type="button" onClick={onClose} className="absolute top-3 right-3 p-2 rounded-lg hover:bg-brand-warm text-brand-muted" aria-label="Zavrieť">
          <X className="w-5 h-5" />
        </button>
        <div className="pr-8">
          <h2 className="font-semibold text-brand-text">Upraviť kópiu v špeciálnej banke</h2>
          <p className="text-xs text-brand-muted mt-1">Pôvodný kvíz ani bežná banka sa nezmenia.</p>
        </div>

        <div>
          <label className="label">Text otázky</label>
          <textarea aria-label="Text otázky" className="input min-h-[72px] text-sm" value={draft.body} onChange={(e) => patch({ body: e.target.value })} />
          <MathFieldAssist value={draft.body} />
        </div>

        {mode === "choice" && (
          <div className="space-y-2">
            <label className="label">Možnosti A–F</label>
            {options.map((option, index) => (
              <div key={index} className="flex items-center gap-2">
                <label className="flex items-center gap-1 shrink-0 w-14 cursor-pointer text-sm">
                  <input
                    type="checkbox"
                    checked={checks.includes(index)}
                    onChange={() => {
                      setAnswersTouched(true);
                      setChecks(checks.includes(index) ? checks.filter((c) => c !== index) : [...checks, index]);
                    }}
                  />
                  <span className="font-mono text-brand-muted">{optionLetter(index)})</span>
                </label>
                <input
                  className="input text-sm py-2 flex-1 min-w-0"
                  value={option}
                  onChange={(e) => {
                    setAnswersTouched(true);
                    setOptions(options.map((o, i) => (i === index ? e.target.value : o)));
                  }}
                />
              </div>
            ))}
          </div>
        )}
        {mode === "order" && (
          <div>
            <label className="label">Položky v správnom poradí</label>
            <OrderItemFields
              items={orderItems}
              onChange={(items) => {
                setAnswersTouched(true);
                setOrderItems(items);
              }}
            />
          </div>
        )}
        {mode === "match" && (
          <div>
            <label className="label">Priradenie</label>
            <MatchPairFields
              left={match.left}
              right={match.right}
              assign={match.assign}
              onChange={(left, right, assign) => {
                setAnswersTouched(true);
                setMatch({ left, right, assign });
              }}
            />
          </div>
        )}
        {mode === "text" && (
          <div>
            <label className="label">Správna odpoveď</label>
            <input aria-label="Správna odpoveď" className="input text-sm py-2" value={draft.answer} onChange={(e) => patch({ answer: e.target.value })} />
            <MathFieldAssist value={draft.answer} showHint={false} />
          </div>
        )}

        {original.kind !== "normal" && (
          <div>
            <label className="label">Popis ukážky (pre teba)</label>
            <input className="input text-sm py-2" value={draft.mediaLabel ?? ""} onChange={(e) => patch({ mediaLabel: e.target.value })} />
          </div>
        )}
        {isAudio && <AudioUrlField value={draft.audioUrl ?? ""} onChange={(audioUrl) => patch({ audioUrl })} onUploadError={setError} />}
        {isVideo && <VideoUrlField value={draft.videoUrl ?? ""} onChange={(videoUrl) => patch({ videoUrl })} onUploadError={setError} />}
        {showImage && <ImageUrlField value={draft.imageUrl ?? ""} onChange={(imageUrl) => patch({ imageUrl })} onUploadError={setError} />}

        <div>
          <label className="label">Tagy</label>
          <TagSuggestInput className="input text-sm py-2" value={tagsText} onChange={setTagsText} />
        </div>
        <div>
          <label className="label">Info pre teba</label>
          <textarea className="input min-h-[56px] text-sm" value={draft.hostNote ?? ""} onChange={(e) => patch({ hostNote: e.target.value })} />
        </div>

        {error && <p className="text-sm text-red-500">{error}</p>}
        <div className="flex gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-outline justify-center text-sm py-2 px-4 flex-1">Zrušiť</button>
          <button type="button" disabled={saving} onClick={() => void save()} className="btn-primary justify-center text-sm py-2 px-4 flex-1 disabled:opacity-60">
            {saving ? "Ukladám…" : "Uložiť"}
          </button>
        </div>
      </div>
    </div>
  );
}
