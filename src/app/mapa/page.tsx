import type { Metadata } from "next";
import Link from "next/link";
import { MAPA_PASS_PERCENT, MAPA_QUIZZES } from "@/lib/mapa-data";
import { buildPageMetadata } from "@/lib/seo";

export const metadata: Metadata = buildPageMetadata({
  title: "Mapa",
  description:
    "Slepé mapy Mudrc: USA, Európa, Ázia a Afrika. Nájdi regióny na mape — bez reklám, bez prihlásenia.",
  path: "/mapa",
});

export default function MapaHubPage() {
  return (
    <div className="min-h-screen bg-brand-bg pt-16">
      <section className="bg-brand-warm border-b border-brand-border">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <span className="text-brand-orange-readable text-sm font-semibold uppercase tracking-wider">
            Pub kvíz · slepá mapa
          </span>
          <h1 className="font-display text-6xl sm:text-7xl text-brand-text tracking-wide mt-3">MAPA</h1>
          <p className="text-brand-muted text-lg mt-3 max-w-xl">
            Ukážeme názov — klikni na správny región. Zlá odpoveď sa počíta ako miss a ide sa ďalej.
            Od {MAPA_PASS_PERCENT}&nbsp;% je bodovaný výsledok / úspech.
          </p>
        </div>
      </section>

      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
        <ul className="space-y-4">
          {MAPA_QUIZZES.map((quiz) => (
            <li key={quiz.id}>
              <Link
                href={quiz.href}
                className="flex items-center justify-between gap-4 rounded-2xl border border-brand-border bg-brand-card px-5 py-5 hover:border-brand-orange hover:shadow-md transition-[border-color,box-shadow] duration-200"
              >
                <div>
                  <p className="font-display text-3xl text-brand-text tracking-wide">{quiz.title}</p>
                  <p className="text-brand-muted text-sm mt-1">
                    {quiz.subtitle} · {quiz.regionCount} regiónov
                  </p>
                </div>
                <span className="btn-primary text-sm px-5 py-2.5 shrink-0">Hrať</span>
              </Link>
            </li>
          ))}
        </ul>

        <p className="mt-10 text-xs text-brand-muted-light leading-relaxed">
          Mapové podklady: Natural Earth 110m (public domain). Bez reklám, bez prihlásenia. Skóre na
          kvízovú noc si môžete zapísať manuálne z percent na konci.
        </p>
      </section>
    </div>
  );
}
