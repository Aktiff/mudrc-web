"use client";

import { useId, useState } from "react";

const MIN_FIELDS = 2;
const MAX_FIELDS = 20;
const INITIAL_COUNT = 4;

const PLACEHOLDERS = ["Európa", "Ázia", "Afrika", "Amerika", "Austrália", "Antarktída"];

function emptyFields(count: number): string[] {
  return Array.from({ length: count }, () => "");
}

export default function RollPicker() {
  const baseId = useId();
  const [fields, setFields] = useState(() => emptyFields(INITIAL_COUNT));
  const [result, setResult] = useState<string | null>(null);
  const [resultKey, setResultKey] = useState(0);
  const [error, setError] = useState<string | null>(null);

  function updateField(index: number, value: string) {
    setFields((prev) => prev.map((item, i) => (i === index ? value : item)));
    setError(null);
  }

  function addField() {
    if (fields.length >= MAX_FIELDS) return;
    setFields((prev) => [...prev, ""]);
    setError(null);
  }

  function removeField() {
    if (fields.length <= MIN_FIELDS) return;
    setFields((prev) => prev.slice(0, -1));
    setError(null);
  }

  function draw() {
    const filled = fields.map((f) => f.trim()).filter(Boolean);
    if (filled.length === 0) {
      setResult(null);
      setError("Vyplň aspoň jednu možnosť.");
      return;
    }
    const pick = filled[Math.floor(Math.random() * filled.length)]!;
    setError(null);
    setResult(pick);
    setResultKey((k) => k + 1);
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        {fields.map((value, index) => (
          <label key={`${baseId}-${index}`} className="block">
            <span className="sr-only">Možnosť {index + 1}</span>
            <input
              type="text"
              className="input text-lg py-3"
              value={value}
              onChange={(e) => updateField(index, e.target.value)}
              placeholder={PLACEHOLDERS[index] ?? `Možnosť ${index + 1}`}
              autoComplete="off"
            />
          </label>
        ))}
      </div>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          className="btn-outline text-sm px-5 py-2.5"
          onClick={addField}
          disabled={fields.length >= MAX_FIELDS}
        >
          Pridať pole
        </button>
        <button
          type="button"
          className="btn-outline text-sm px-5 py-2.5"
          onClick={removeField}
          disabled={fields.length <= MIN_FIELDS}
        >
          Odobrať pole
        </button>
        <span className="self-center text-xs text-brand-muted-light">
          {fields.length} / {MAX_FIELDS}
        </span>
      </div>

      <div className="flex flex-wrap gap-3 items-center">
        <button type="button" className="btn-primary text-lg px-8 py-4" onClick={draw}>
          {result ? "Vylosovať znova" : "Vylosovať"}
        </button>
      </div>

      {error ? (
        <p className="text-brand-orange-readable font-semibold" role="alert">
          {error}
        </p>
      ) : null}

      {result ? (
        <div
          key={resultKey}
          className="roll-result rounded-2xl border border-brand-orange bg-brand-tint px-6 py-10 text-center"
          aria-live="polite"
        >
          <p className="text-brand-muted text-sm font-semibold uppercase tracking-wider mb-3">
            Vylosované
          </p>
          <p className="font-display text-5xl sm:text-7xl text-brand-text tracking-wide break-words">
            {result}
          </p>
        </div>
      ) : null}
    </div>
  );
}
