"use client";

import type { CSSProperties, FocusEvent } from "react";
import { Trash2 } from "lucide-react";
import { TeamAutocomplete } from "@/components/TeamAutocomplete";

export type QuizScoreRow = { name: string; scores: number[]; players: number };

type Props = {
  rows: QuizScoreRow[];
  rounds: number;
  suggestions: string[];
  onChange: (index: number, field: "name" | "players" | number, value: string | number) => void;
  onRemove: (index: number) => void;
  /** Zobrazí sa pri hráčoch, keď je počet 0 (napr. „0“). */
  playersPlaceholder?: string;
};

function formatTotal(value: number): number {
  return value % 1 === 0 ? value : Number(value.toFixed(2));
}

function totalOf(scores: number[]): number {
  return scores.reduce((sum, score) => sum + (Number(score) || 0), 0);
}

/** Na mobile ťuknutie označí „0“, takže sa rovno píše nové číslo. */
function selectOnFocus(event: FocusEvent<HTMLInputElement>) {
  event.currentTarget.select();
}

/**
 * Riadky výsledkov tímov. Na PC tabuľka (Tím, K1…, Body, Hráči), na mobile karta na tím:
 * meno cez celú šírku a body za kolá v mriežke pod ním.
 */
export default function QuizScoreRows({
  rows,
  rounds,
  suggestions,
  onChange,
  onRemove,
  playersPlaceholder = "0",
}: Props) {
  const roundCount = Math.max(1, rounds || 4);
  const desktopColumns = { "--score-cols": `minmax(7rem,1fr) repeat(${roundCount}, minmax(3rem,4rem)) minmax(2.75rem,3.5rem) minmax(3rem,4rem) 2rem` } as CSSProperties;

  return (
    <div className="space-y-2">
      <div
        className="hidden md:grid gap-2 mb-1 [grid-template-columns:var(--score-cols)]"
        style={desktopColumns}
      >
        <span className="text-xs text-brand-muted uppercase tracking-wider font-medium">Tím</span>
        {Array.from({ length: roundCount }, (_, i) => (
          <span key={i} className="text-xs text-brand-muted uppercase tracking-wider font-medium text-center">
            K{i + 1}
          </span>
        ))}
        <span className="text-xs text-brand-orange uppercase tracking-wider font-semibold text-center">Body</span>
        <span className="text-xs text-brand-muted uppercase tracking-wider font-medium text-center">Hráči</span>
        <span />
      </div>

      {rows.map((team, i) => (
        <div
          key={i}
          data-testid="score-row"
          className="rounded-xl border border-brand-border bg-brand-surface/40 p-3 space-y-3 md:space-y-0 md:p-0 md:border-0 md:bg-transparent md:rounded-none md:grid md:gap-2 md:items-center md:[grid-template-columns:var(--score-cols)]"
          style={desktopColumns}
        >
          <div className="flex items-center gap-2 md:contents">
            <div className="flex-1 min-w-0">
              <TeamAutocomplete
                className="input py-2.5"
                value={team.name}
                onChange={(value) => onChange(i, "name", value)}
                suggestions={suggestions}
                placeholder={`Tím ${i + 1}`}
              />
            </div>
            <button
              type="button"
              onClick={() => onRemove(i)}
              className="md:hidden shrink-0 h-11 w-11 inline-flex items-center justify-center rounded-xl border border-brand-border text-brand-muted hover:text-red-500 hover:border-red-300 transition-colors"
              aria-label={`Odstrániť ${team.name.trim() || `tím ${i + 1}`}`}
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>

          <div className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(4.25rem,1fr))] md:contents">
            {Array.from({ length: roundCount }, (_, k) => (
              <label key={k} className="block min-w-0 md:contents">
                <span className="block text-[11px] text-brand-muted uppercase tracking-wider font-medium text-center mb-1 md:hidden">
                  K{k + 1}
                </span>
                <input
                  className="input py-2.5 px-2 text-center w-full"
                  type="number"
                  inputMode="decimal"
                  step="0.01"
                  min="0"
                  aria-label={`${team.name.trim() || `Tím ${i + 1}`} – kolo ${k + 1}`}
                  value={team.scores[k] ?? 0}
                  onFocus={selectOnFocus}
                  onChange={(e) => onChange(i, k, e.target.value)}
                />
              </label>
            ))}
            <div className="min-w-0 text-center md:flex md:items-center md:justify-center">
              <span className="block text-[11px] text-brand-orange uppercase tracking-wider font-semibold mb-1 md:hidden">
                Body
              </span>
              <span className="font-display text-2xl text-brand-orange leading-[2.75rem] md:leading-none">
                {formatTotal(totalOf(team.scores))}
              </span>
            </div>
            <label className="block min-w-0 md:contents">
              <span className="block text-[11px] text-brand-muted uppercase tracking-wider font-medium text-center mb-1 md:hidden">
                Hráči
              </span>
              <input
                className="input py-2.5 px-2 text-center w-full"
                type="number"
                inputMode="numeric"
                min="0"
                max="99"
                aria-label={`${team.name.trim() || `Tím ${i + 1}`} – hráči`}
                value={team.players || ""}
                placeholder={playersPlaceholder}
                onFocus={selectOnFocus}
                onChange={(e) => onChange(i, "players", e.target.value)}
              />
            </label>
          </div>

          <button
            type="button"
            onClick={() => onRemove(i)}
            className="hidden md:flex justify-center text-brand-muted-light hover:text-red-400 transition-colors"
            aria-label={`Odstrániť ${team.name.trim() || `tím ${i + 1}`}`}
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
