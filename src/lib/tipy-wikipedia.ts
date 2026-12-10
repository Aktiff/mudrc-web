/**
 * Death watch via Wikidata P570 (date of death).
 * Prefer Wikidata over scraping Wikipedia HTML — stable structured claim.
 *
 * Optional cross-check: if wikipediaTitle is set, we can later inspect sk/en wiki
 * categories; MVP uses P570 only.
 */

import type { TipyCelebrity, TipyStore } from "@/lib/tipy-domain";

type WikidataEntity = {
  claims?: {
    P570?: Array<{
      mainsnak?: {
        datavalue?: {
          value?: {
            time?: string;
          };
        };
      };
    }>;
  };
};

function parseWikidataTime(time: string | undefined): string | null {
  if (!time) return null;
  // Wikidata format: +2024-03-15T00:00:00Z
  const m = time.match(/([+-]?\d+)-(\d{2})-(\d{2})/);
  if (!m) return null;
  const year = m[1].replace(/^\+/, "");
  return `${year}-${m[2]}-${m[3]}`;
}

export function celebritiesToWatch(store: TipyStore): TipyCelebrity[] {
  const lockedIds = new Set<string>();
  for (const entry of store.entries) {
    if (!entry.locked) continue;
    for (const id of entry.celebrityIds) lockedIds.add(id);
  }
  // Prefer locked picks; if nobody locked yet, still poll seed (useful for smoke tests).
  const pool =
    lockedIds.size > 0
      ? store.celebrities.filter((c) => lockedIds.has(c.id))
      : store.celebrities;
  return pool.filter((c) => c.alive && c.wikidataId);
}

async function fetchDeathDates(
  wikidataIds: string[]
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!wikidataIds.length) return out;

  // Wikidata allows pipe-separated ids; keep batches modest.
  const chunkSize = 40;
  for (let i = 0; i < wikidataIds.length; i += chunkSize) {
    const chunk = wikidataIds.slice(i, i + chunkSize);
    const url = new URL("https://www.wikidata.org/w/api.php");
    url.searchParams.set("action", "wbgetentities");
    url.searchParams.set("ids", chunk.join("|"));
    url.searchParams.set("props", "claims");
    url.searchParams.set("format", "json");

    const res = await fetch(url.toString(), {
      headers: {
        "User-Agent": "mudrc-tipy/0.1 (tipy.mudrc.sk; contact@mudrc.sk)",
        Accept: "application/json",
      },
      next: { revalidate: 0 },
    });
    if (!res.ok) {
      throw new Error(`Wikidata HTTP ${res.status}`);
    }
    const body = (await res.json()) as { entities?: Record<string, WikidataEntity> };
    for (const [id, entity] of Object.entries(body.entities ?? {})) {
      const time = entity.claims?.P570?.[0]?.mainsnak?.datavalue?.value?.time;
      const iso = parseWikidataTime(time);
      if (iso) out.set(id, iso);
    }
  }
  return out;
}

export type PollResult = {
  checked: number;
  newlyDead: Array<{ celebrityId: string; name: string; deathDate: string; wikidataId: string }>;
  error?: string;
};

export async function pollWikidataDeaths(store: TipyStore): Promise<PollResult> {
  const watch = celebritiesToWatch(store);
  const ids = watch.map((c) => c.wikidataId!).filter(Boolean);
  try {
    const deaths = await fetchDeathDates(ids);
    const newlyDead: PollResult["newlyDead"] = [];
    for (const c of watch) {
      const wid = c.wikidataId!;
      const deathDate = deaths.get(wid);
      if (!deathDate) continue;
      newlyDead.push({
        celebrityId: c.id,
        name: c.name,
        deathDate,
        wikidataId: wid,
      });
    }
    return { checked: watch.length, newlyDead };
  } catch (error) {
    const message = error instanceof Error ? error.message : "Wikidata poll failed";
    return { checked: watch.length, newlyDead: [], error: message };
  }
}

/**
 * Soft Wikipedia summary check (optional helper / future enrichment).
 * Looks for death-year category hints in page HTML extract — not authoritative alone.
 */
export async function wikipediaMentionsDeath(title: string, lang = "en"): Promise<boolean> {
  const url = new URL(`https://${lang}.wikipedia.org/w/api.php`);
  url.searchParams.set("action", "query");
  url.searchParams.set("prop", "extracts|categories");
  url.searchParams.set("exintro", "1");
  url.searchParams.set("explaintext", "1");
  url.searchParams.set("titles", title);
  url.searchParams.set("format", "json");
  url.searchParams.set("cllimit", "20");

  const res = await fetch(url.toString(), {
    headers: { "User-Agent": "mudrc-tipy/0.1 (tipy.mudrc.sk; contact@mudrc.sk)" },
  });
  if (!res.ok) return false;
  const body = (await res.json()) as {
    query?: { pages?: Record<string, { extract?: string; categories?: Array<{ title: string }> }> };
  };
  const page = Object.values(body.query?.pages ?? {})[0];
  if (!page) return false;
  const extract = (page.extract || "").toLowerCase();
  if (/\b(died|death|zomrel|zomrela|úmrtie)\b/.test(extract)) return true;
  return (page.categories || []).some((c) => /deaths?$/i.test(c.title) || /úmrtia/i.test(c.title));
}
