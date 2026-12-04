import usa from "@/data/maps/usa.json";
import europa from "@/data/maps/europa.json";
import azia from "@/data/maps/azia.json";
import afrika from "@/data/maps/afrika.json";

/** Bodovaný výsledok / úspech od tohto percenta (vrátane). */
export const MAPA_PASS_PERCENT = 70;

export type MapRegion = {
  id: string;
  name: string;
  d: string;
};

export type MapDataset = {
  id: string;
  title: string;
  viewBox: string;
  attribution: string;
  note: string | null;
  regions: MapRegion[];
};

export type MapaQuizId = "usa" | "europa" | "azia" | "afrika";

export type MapaQuizMeta = {
  id: MapaQuizId;
  slug: MapaQuizId;
  title: string;
  subtitle: string;
  regionCount: number;
  href: string;
};

const DATASETS: Record<MapaQuizId, MapDataset> = {
  usa: usa as MapDataset,
  europa: europa as MapDataset,
  azia: azia as MapDataset,
  afrika: afrika as MapDataset,
};

export const MAPA_QUIZZES: MapaQuizMeta[] = [
  {
    id: "usa",
    slug: "usa",
    title: "USA",
    subtitle: "50 štátov",
    regionCount: DATASETS.usa.regions.length,
    href: "/mapa/usa",
  },
  {
    id: "europa",
    slug: "europa",
    title: "Európa",
    subtitle: "krajiny",
    regionCount: DATASETS.europa.regions.length,
    href: "/mapa/europa",
  },
  {
    id: "azia",
    slug: "azia",
    title: "Ázia",
    subtitle: "krajiny",
    regionCount: DATASETS.azia.regions.length,
    href: "/mapa/azia",
  },
  {
    id: "afrika",
    slug: "afrika",
    title: "Afrika",
    subtitle: "krajiny",
    regionCount: DATASETS.afrika.regions.length,
    href: "/mapa/afrika",
  },
];

export function isMapaQuizId(value: string): value is MapaQuizId {
  return value in DATASETS;
}

export function getMapDataset(id: MapaQuizId): MapDataset {
  return DATASETS[id];
}

/** Fisher–Yates; volaj len na klientovi. */
export function shuffleIds<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
