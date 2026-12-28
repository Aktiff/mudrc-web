"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Calendar, ChevronLeft, ChevronRight } from "lucide-react";
import { formatPollOptionLabel, normalizePollDateLabel, pollOptionKey, pollOptionsMatch } from "@/lib/poll";

const DAY_LABELS = ["Po", "Ut", "St", "Št", "Pi", "So", "Ne"];
const MONTH_LABELS = [
  "Január",
  "Február",
  "Marec",
  "Apríl",
  "Máj",
  "Jún",
  "Júl",
  "August",
  "September",
  "Október",
  "November",
  "December",
];

function parseDate(val: string): Date | null {
  if (!val) return null;
  const parts = val.split(".");
  if (parts.length !== 3) return null;
  const d = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10) - 1;
  const y = parseInt(parts[2], 10);
  if (Number.isNaN(d) || Number.isNaN(m) || Number.isNaN(y)) return null;
  return new Date(y, m, d);
}

function formatDate(d: Date): string {
  return normalizePollDateLabel(
    `${d.getDate()}.${d.getMonth() + 1}.${d.getFullYear()}`
  );
}

function getWeekdayMon(date: Date): number {
  return (date.getDay() + 6) % 7;
}

type Props = {
  selected: string[];
  onChange: (dates: string[]) => void;
  onSave: () => void;
  saving?: boolean;
};

export function PollAdminMultiDatePicker({ selected, onChange, onSave, saving = false }: Props) {
  const [open, setOpen] = useState(false);
  const today = new Date();
  const firstSelected = selected.map(parseDate).find(Boolean);
  const [view, setView] = useState<{ year: number; month: number }>({
    year: firstSelected?.getFullYear() ?? today.getFullYear(),
    month: firstSelected?.getMonth() ?? today.getMonth(),
  });
  const ref = useRef<HTMLDivElement>(null);

  const selectedKeys = useMemo(() => new Set(selected.map(pollOptionKey)), [selected]);

  useEffect(() => {
    const handler = (event: MouseEvent) => {
      if (ref.current && !ref.current.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const prevMonth = () =>
    setView((current) =>
      current.month === 0 ? { year: current.year - 1, month: 11 } : { ...current, month: current.month - 1 }
    );
  const nextMonth = () =>
    setView((current) =>
      current.month === 11 ? { year: current.year + 1, month: 0 } : { ...current, month: current.month + 1 }
    );

  const firstDay = getWeekdayMon(new Date(view.year, view.month, 1));
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array(firstDay).fill(null),
    ...Array.from({ length: daysInMonth }, (_, index) => index + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  const toggleDay = (day: number) => {
    const nextDate = formatDate(new Date(view.year, view.month, day));
    const nextKey = pollOptionKey(nextDate);
    if (selectedKeys.has(nextKey)) {
      onChange(selected.filter((entry) => pollOptionKey(entry) !== nextKey));
      return;
    }
    onChange([...selected, nextDate].sort((a, b) => {
      const dateA = parseDate(a)?.getTime() ?? 0;
      const dateB = parseDate(b)?.getTime() ?? 0;
      return dateA - dateB;
    }));
  };

  const isSelected = (day: number) => selectedKeys.has(pollOptionKey(formatDate(new Date(view.year, view.month, day))));
  const isToday = (day: number) =>
    today.getFullYear() === view.year && today.getMonth() === view.month && today.getDate() === day;

  return (
    <div className="space-y-4">
      <div className="relative" ref={ref}>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          className="input w-full sm:w-auto sm:min-w-[280px] pr-10 text-left cursor-pointer flex items-center gap-2"
        >
          <Calendar className="w-4 h-4 text-brand-muted shrink-0" />
          {selected.length > 0
            ? `Vybrané termíny: ${selected.length}`
            : "Otvoriť kalendár a vybrať termíny"}
        </button>

        {open && (
          <div className="absolute z-50 top-full mt-2 left-0 bg-brand-card border border-brand-border rounded-2xl shadow-xl p-4 w-[min(100vw-2rem,320px)]">
            <div className="flex items-center justify-between mb-3">
              <button type="button" onClick={prevMonth} className="p-1.5 rounded-lg hover:bg-brand-surface transition-colors">
                <ChevronLeft className="w-4 h-4 text-brand-muted" />
              </button>
              <span className="text-sm font-semibold text-brand-text">
                {MONTH_LABELS[view.month]} {view.year}
              </span>
              <button type="button" onClick={nextMonth} className="p-1.5 rounded-lg hover:bg-brand-surface transition-colors">
                <ChevronRight className="w-4 h-4 text-brand-muted" />
              </button>
            </div>

            <p className="text-brand-muted text-xs mb-3">
              Klikni na viac dní naraz. Označené dni sa pridajú do zoznamu termínov.
            </p>

            <div className="grid grid-cols-7 gap-0.5 mb-1">
              {DAY_LABELS.map((label) => (
                <div key={label} className="text-center text-xs text-brand-muted font-medium py-1">
                  {label}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((day, index) => (
                <div key={index} className="aspect-square flex items-center justify-center">
                  {day !== null && (
                    <button
                      type="button"
                      onClick={() => toggleDay(day)}
                      className={`w-8 h-8 rounded-lg text-sm font-medium transition-all ${
                        isSelected(day)
                          ? "bg-brand-orange text-white shadow-sm"
                          : isToday(day)
                            ? "bg-brand-orange/10 text-brand-orange-readable border border-brand-orange/30"
                            : "text-brand-text hover:bg-brand-surface"
                      }`}
                    >
                      {day}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-3 mt-4 pt-4 border-t border-brand-border">
              <span className="text-brand-muted text-xs">{selected.length} vybraných termínov</span>
              <button type="button" onClick={() => setOpen(false)} className="text-sm font-semibold text-brand-orange-readable hover:underline">
                Zavrieť kalendár
              </button>
            </div>
          </div>
        )}
      </div>

      {selected.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {selected.map((option) => (
            <span
              key={pollOptionKey(option)}
              className="inline-flex items-center gap-2 rounded-full border border-brand-border bg-brand-surface px-3 py-1.5 text-sm text-brand-text"
            >
              {formatPollOptionLabel(option)}
              <button
                type="button"
                onClick={() => onChange(selected.filter((entry) => !pollOptionsMatch(entry, option)))}
                className="text-brand-muted hover:text-red-500 transition-colors"
                aria-label={`Odstrániť ${formatPollOptionLabel(option)}`}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={onSave}
        disabled={saving || selected.length === 0}
        className="btn-primary px-4 py-2.5 disabled:opacity-50"
      >
        {saving ? "Ukladám termíny…" : `Uložiť termíny (${selected.length})`}
      </button>
    </div>
  );
}
