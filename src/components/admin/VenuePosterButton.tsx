"use client";

import { useState } from "react";
import { ImageDown } from "lucide-react";
import { parseSkEventDateTime } from "@/lib/data";
import { posterFileName, renderPosterPng, type PosterEvent } from "@/lib/venue-poster";

type Props = { event: PosterEvent; disabled?: boolean };

function isPastDate(date: string | undefined): boolean {
  const day = parseSkEventDateTime(date ?? "");
  return day !== null && day.getTime() < new Date().setHours(0, 0, 0, 0);
}

export default function VenuePosterButton({ event, disabled = false }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");

  async function download() {
    setBusy(true);
    setNote("");
    try {
      const url = URL.createObjectURL(await renderPosterPng(event));
      const link = document.createElement("a");
      link.href = url;
      link.download = posterFileName(event);
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      if (isPastDate(event.date)) setNote(`Pozor, termín ${event.date} na plagáte už prešiel.`);
    } catch (error) {
      console.error("poster:", error);
      setNote("Plagát sa nepodarilo vytvoriť. Skús to znova.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 min-w-0">
      <button
        type="button"
        onClick={() => void download()}
        disabled={busy || disabled}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] w-full sm:w-auto text-sm font-semibold px-4 py-2 rounded-xl border border-brand-orange/40 text-brand-orange-readable bg-brand-tint/40 hover:bg-brand-tint transition-colors disabled:opacity-60"
      >
        <ImageDown className="w-4 h-4" />
        {busy ? "Vytváram plagát…" : "Vygenerovať plagát"}
      </button>
      {note && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">{note}</p>}
    </div>
  );
}
