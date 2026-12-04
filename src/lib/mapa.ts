import type { Metadata } from "next";
import { buildPageMetadata } from "@/lib/seo";
import { getMapDataset, MAPA_QUIZZES, type MapaQuizId } from "@/lib/mapa-data";

export {
  MAPA_PASS_PERCENT,
  MAPA_QUIZZES,
  getMapDataset,
  isMapaQuizId,
  shuffleIds,
  type MapDataset,
  type MapRegion,
  type MapaQuizId,
  type MapaQuizMeta,
} from "@/lib/mapa-data";

export function mapaQuizMetadata(id: MapaQuizId): Metadata {
  const quiz = MAPA_QUIZZES.find((q) => q.id === id)!;
  const data = getMapDataset(id);
  return buildPageMetadata({
    title: `Mapa · ${quiz.title}`,
    description: `Nájdi ${data.regions.length} regiónov na slepej mape — ${data.title}. Bez reklám, bez prihlásenia.`,
    path: `/mapa/${id}`,
  });
}
