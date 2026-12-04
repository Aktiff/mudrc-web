"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { MAPA_PASS_PERCENT, shuffleIds, type MapDataset } from "@/lib/mapa-data";

type RegionState = "idle" | "correct" | "missed" | "flash-wrong" | "reveal";

type Props = {
  dataset: MapDataset;
};

const mapaVars = {
  "--mapa-idle": "var(--surface)",
  "--mapa-stroke": "var(--border)",
  "--mapa-correct": "#2f9e5d",
  "--mapa-missed": "#6b7280",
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

    setBusy(true);
    if (regionId === targetId) {
      setStates((prev) => ({ ...prev, [regionId]: "correct" }));
      timerRef.current = window.setTimeout(() => {
        finishOrAdvance(index + 1, correctCount + 1);
      }, 280);
      return;
    }

    // Zlá odpoveď = miss + posun ďalej (hry vždy dojdú do konca).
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
          <div className="rounded-2xl border border-brand-border bg-brand-card overflow-hidden touch-manipulation">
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
                  strokeWidth={1}
                  vectorEffect="non-scaling-stroke"
                  className="cursor-pointer transition-[fill] duration-150 hover:brightness-110"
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
      )}
    </div>
  );
}
