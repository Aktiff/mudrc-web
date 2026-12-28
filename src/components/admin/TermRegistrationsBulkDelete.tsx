"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";

type Props = {
  termLabel: string;
  count: number;
  busy?: boolean;
  onDelete: () => void | Promise<void>;
};

function registrationsPhrase(count: number): string {
  if (count === 1) return "1 registráciu";
  if (count >= 2 && count <= 4) return `${count} registrácie`;
  return `${count} registrácií`;
}

export default function TermRegistrationsBulkDelete({ termLabel, count, busy = false, onDelete }: Props) {
  const [step, setStep] = useState<0 | 1 | 2>(0);

  if (count <= 0) return null;

  const reset = () => setStep(0);

  return (
    <div className="w-full sm:w-auto min-w-0">
      {step === 0 ? (
        <button
          type="button"
          onClick={() => setStep(1)}
          disabled={busy}
          className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
        >
          <Trash2 className="w-4 h-4 shrink-0" />
          Zmazať všetky
        </button>
      ) : (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30 p-3 space-y-2">
          <p className="text-sm text-brand-text">
            {step === 1
              ? `Naozaj zmazať ${registrationsPhrase(count)} termínu ${termLabel}? Registrácie iných termínov ostanú.`
              : `Posledné potvrdenie: zmazať ${registrationsPhrase(count)} termínu ${termLabel} natrvalo?`}
          </p>
          <div className="flex flex-col sm:flex-row flex-wrap gap-2">
            <button
              type="button"
              onClick={reset}
              disabled={busy}
              className="inline-flex items-center justify-center text-sm font-semibold px-3 py-2 rounded-xl border border-brand-border text-brand-text hover:bg-brand-warm disabled:opacity-50"
            >
              Zrušiť
            </button>
            {step === 1 ? (
              <button
                type="button"
                onClick={() => setStep(2)}
                disabled={busy}
                className="inline-flex items-center justify-center text-sm font-semibold px-3 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50"
              >
                Áno, pokračovať
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  void Promise.resolve(onDelete()).finally(reset);
                }}
                disabled={busy}
                className="inline-flex items-center justify-center gap-1.5 text-sm font-semibold px-3 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 disabled:opacity-50"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                {busy ? "Mažem…" : "Áno, zmazať všetky"}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
