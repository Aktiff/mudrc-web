import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import MapQuiz from "@/components/mapa/MapQuiz";
import { getMapDataset, isMapaQuizId, mapaQuizMetadata, MAPA_QUIZZES } from "@/lib/mapa";

type Props = { params: { quiz: string } };

export function generateStaticParams() {
  return MAPA_QUIZZES.map((q) => ({ quiz: q.slug }));
}

export function generateMetadata({ params }: Props): Metadata {
  if (!isMapaQuizId(params.quiz)) return {};
  return mapaQuizMetadata(params.quiz);
}

export default function MapaQuizPage({ params }: Props) {
  if (!isMapaQuizId(params.quiz)) notFound();
  const dataset = getMapDataset(params.quiz);
  const meta = MAPA_QUIZZES.find((q) => q.id === params.quiz)!;

  return (
    <div className="min-h-screen bg-brand-bg pt-16">
      <div className="border-b border-brand-border bg-brand-warm">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 flex flex-wrap items-end justify-between gap-3">
          <div>
            <Link href="/mapa" className="text-sm text-brand-muted hover:text-brand-orange transition-colors">
              ← Všetky mapy
            </Link>
            <h1 className="font-display text-4xl sm:text-5xl text-brand-text tracking-wide mt-2">
              {meta.title}
            </h1>
            <p className="text-brand-muted text-sm mt-1">
              {meta.subtitle} · {dataset.regions.length} regiónov
            </p>
          </div>
        </div>
      </div>

      <MapQuiz dataset={dataset} />

      <footer className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pb-12 pt-2 space-y-2">
        {dataset.note ? <p className="text-xs text-brand-muted">{dataset.note}</p> : null}
        <p className="text-xs text-brand-muted-light">
          Zdroj máp: {dataset.attribution}. Nie je to Sporcle — vlastná implementácia Mudrc.
        </p>
      </footer>
    </div>
  );
}
