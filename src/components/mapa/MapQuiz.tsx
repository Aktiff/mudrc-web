"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { MAPA_PASS_PERCENT, shuffleIds, type MapDataset } from "@/lib/mapa-data";

type RegionState = "idle" | "correct" | "missed" | "flash-wrong" | "reveal";

type Props = {
  dataset: MapDataset;
};

/** High-contrast map palette (independent of dark theme surfaces). */
const mapaVars = {
  "--mapa-bg": "#b8b8b4",
  "--mapa-idle": "#ffffff",
  "--mapa-idle-hover": "#e8e8e4",
  "--mapa-stroke": "#000000",
  "--mapa-correct": "#1f8a4c",
  "--mapa-correct-hover": "#187a42",
  "--mapa-missed": "#8a6a6a",
  "--mapa-missed-hover": "#7a5a5a",
  "--mapa-reveal": "#d4aa00",
  "--mapa-wrong": "#c43c3c",
} as CSSProperties;

export default function MapQuiz({ dataset }: Props) {
  const byId = useMemo(() => {
    const map = new Map<string, (typeof dataset.regions)[number]>();
    for (const r of dataset.regions) map.set(r.id, r);
    return map;
  }, [dataset.regions]);

  const [order, setOrder] = useState<string[]>([]);
  const [index, setIndex] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [states, setStates] = useState<Record<string, RegionState>>({});
  const [correctNames, setCorrectNames] = useState<string[]>([]);
  const [missedNames, setMissedNames] = useState<string[]>([]);
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [finished, setFinished] = useState(false);
  const [started, setStarted] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearTimer = () => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const start = useCallback(() => {
    clearTimer();
    const ids = shuffleIds(dataset.regions.map((r) => r.id));
    setOrder(ids);
    setIndex(0);
    setCorrectCount(0);
    setStates({});
    setCorrectNames([]);
    setMissedNames([]);
    setLastClicked(null);
    setBusy(false);
    setFinished(false);
    setStarted(true);
  }, [dataset.regions]);

  useEffect(() => {
    start();
    return () => clearTimer();
  }, [start]);

  const total = dataset.regions.length;
  const targetId = order[index];
  const target = targetId ? byId.get(targetId) : undefined;
  const percent = total ? Math.round((correctCount / total) * 100) : 0;
  const passed = percent >= MAPA_PASS_PERCENT;

  const finishOrAdvance = useCallback(
    (nextIndex: number, nextCorrect: number) => {
      if (nextIndex >= order.length) {
        setCorrectCount(nextCorrect);
        setFinished(true);
        setBusy(false);
        return;
      }
      setCorrectCount(nextCorrect);
      setIndex(nextIndex);
      setBusy(false);
    },
    [order.length]
  );

  const onRegionClick = (regionId: string) => {
    if (!started || finished || busy || !targetId) return;
    const current = states[regionId];
    if (current === "correct" || current === "missed") return;

    const clicked = byId.get(regionId);
    const targetRegion = byId.get(targetId);
    setLastClicked(clicked?.name ?? regionId);

    setBusy(true);
    if (regionId === targetId) {
      setStates((prev) => ({ ...prev, [regionId]: "correct" }));
      if (targetRegion) setCorrectNames((prev) => [...prev, targetRegion.name]);
      timerRef.current = window.setTimeout(() => {
        finishOrAdvance(index + 1, correctCount + 1);
      }, 280);
      return;
    }

    // Zlá odpoveď = miss + posun ďalej (hry vždy dojdú do konca).
    if (targetRegion) setMissedNames((prev) => [...prev, targetRegion.name]);
    setStates((prev) => ({
      ...prev,
      [regionId]: "flash-wrong",
      [targetId]: "reveal",
    }));
    timerRef.current = window.setTimeout(() => {
      setStates((prev) => {
        const next = { ...prev, [targetId]: "missed" as const };
        if (next[regionId] === "flash-wrong") next[regionId] = "idle";
        return next;
      });
      finishOrAdvance(index + 1, correctCount);
    }, 450);
  };

  const fillFor = (id: string): string => {
    const s = states[id] ?? "idle";
    if (s === "correct") return "var(--mapa-correct)";
    if (s === "missed") return "var(--mapa-missed)";
    if (s === "reveal") return "var(--mapa-reveal)";
    if (s === "flash-wrong") return "var(--mapa-wrong)";
    return "var(--mapa-idle)";
  };

  const regionClass = (id: string): string => {
    const s = states[id] ?? "idle";
    if (s === "correct") return "mapa-region mapa-region-correct";
    if (s === "missed") return "mapa-region mapa-region-missed";
    if (s === "reveal" || s === "flash-wrong") return "mapa-region";
    return "mapa-region mapa-region-idle";
  };

  const feedbackPanel = (
    <aside className="rounded-2xl border border-brand-border bg-brand-card p-4 sm:p-5 flex flex-col gap-4 min-h-0">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-muted">Kliknuté</p>
        <p className="mt-1 font-semibold text-brand-text text-lg leading-snug break-words">
          {lastClicked ?? "—"}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 min-h-0 flex-1">
        <div className="min-h-0 flex flex-col">
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-2">
            Správne ({correctNames.length})
          </p>
          <ul className="text-sm text-brand-text space-y-1 overflow-auto max-h-40 lg:max-h-64 pr-1">
            {correctNames.length === 0 ? (
              <li className="text-brand-muted-light">Zatiaľ nič</li>
            ) : (
              correctNames.map((name, i) => (
                <li key={`ok-${i}-${name}`}>{name}</li>
              ))
            )}
          </ul>
        </div>
        <div className="min-h-0 flex flex-col">
          <p className="text-xs font-semibold uppercase tracking-wider text-red-700 dark:text-red-400 mb-2">
            Zlé ({missedNames.length})
          </p>
          <ul className="text-sm text-brand-muted space-y-1 overflow-auto max-h-40 lg:max-h-64 pr-1">
            {missedNames.length === 0 ? (
              <li className="text-brand-muted-light">Zatiaľ nič</li>
            ) : (
              missedNames.map((name, i) => (
                <li key={`bad-${i}-${name}`} className="line-through decoration-brand-muted-light">
                  {name}
                </li>
              ))
            )}
          </ul>
        </div>
      </div>
    </aside>
  );

  return (
    <div className="mapa-quiz" style={mapaVars}>
      {!finished && (
        <div className="sticky top-16 z-20 border-b border-brand-border bg-brand-bg/95 backdrop-blur-sm">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-4 flex flex-col sm:flex-row sm:items-center gap-3 sm:gap-6">
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold uppercase tracking-wider text-brand-muted">Nájdi na mape</p>
              <p className="font-display text-3xl sm:text-4xl text-brand-text tracking-wide truncate">
                {target?.name ?? "…"}
              </p>
            </div>
            <div className="flex items-center gap-4 text-sm text-brand-muted shrink-0">
              <span>
                {Math.min(index + 1, total)} / {total}
              </span>
              <span className="text-brand-text font-semibold">Skóre {correctCount}</span>
            </div>
          </div>
          <div className="h-1 bg-brand-border">
            <div
              className="h-full bg-brand-orange transition-[width] duration-300"
              style={{ width: `${total ? (index / total) * 100 : 0}%` }}
            />
          </div>
        </div>
      )}

      {finished ? (
        <div className="max-w-xl mx-auto px-4 sm:px-6 py-16 text-center">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-orange-readable">Výsledok</p>
          <h2 className="font-display text-5xl sm:text-6xl text-brand-text tracking-wide mt-2">
            {correctCount}/{total}
          </h2>
          <p className="text-2xl text-brand-text mt-2 font-semibold">{percent} %</p>
          {passed ? (
            <p className="mt-6 text-lg text-brand-text bg-brand-tint border border-brand-tint-border rounded-2xl px-5 py-4">
              Bodovaný výsledok — úspech! Dosiahol si aspoň {MAPA_PASS_PERCENT}&nbsp;%.
            </p>
          ) : (
            <p className="mt-6 text-brand-muted">
              Pod {MAPA_PASS_PERCENT}&nbsp;% — na bodovaný výsledok treba aspoň {MAPA_PASS_PERCENT}&nbsp;%.
            </p>
          )}
          <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
            <button type="button" onClick={start} className="btn-primary justify-center">
              Hrať znova
            </button>
            <Link href="/mapa" className="btn-outline justify-center">
              Späť na mapy
            </Link>
          </div>
          <div className="mt-10 text-left rounded-2xl border border-brand-border bg-brand-card p-4 max-h-64 overflow-auto">
            <p className="text-xs font-semibold uppercase tracking-wider text-brand-muted mb-3">Prehľad</p>
            <ul className="columns-2 gap-4 text-sm">
              {order.map((id) => {
                const r = byId.get(id);
                const ok = states[id] === "correct";
                return (
                  <li key={id} className={`mb-1 ${ok ? "text-brand-text" : "text-brand-muted line-through"}`}>
                    {r?.name}
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      ) : (
        <div className="max-w-6xl mx-auto px-2 sm:px-4 lg:px-8 py-4 sm:py-6">
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_17rem] lg:gap-4 lg:items-start">
            <div className="lg:order-1 order-2">
              <div className="rounded-2xl border border-brand-border overflow-hidden touch-manipulation bg-[var(--mapa-bg)]">
                <svg
                  viewBox={dataset.viewBox}
                  className="w-full h-auto block select-none"
                  role="img"
                  aria-label={dataset.title}
                >
                  {dataset.regions.map((region) => (
                    <path
                      key={region.id}
                      d={region.d}
                      fill={fillFor(region.id)}
                      stroke="var(--mapa-stroke)"
                      strokeWidth={1.15}
                      vectorEffect="non-scaling-stroke"
                      className={`${regionClass(region.id)} cursor-pointer transition-[fill] duration-150`}
                      style={{ touchAction: "manipulation" }}
                      onClick={() => onRegionClick(region.id)}
                    >
                      <title>{region.name}</title>
                    </path>
                  ))}
                </svg>
              </div>
              <p className="mt-3 text-center text-sm text-brand-muted px-2">
                Ťukni na región. Zlá odpoveď = miss a ide sa ďalej.
              </p>
            </div>
            <div className="lg:order-2 order-1 mb-3 lg:mb-0 lg:sticky lg:top-[9.5rem]">{feedbackPanel}</div>
          </div>
        </div>
      )}
    </div>
  );
}
