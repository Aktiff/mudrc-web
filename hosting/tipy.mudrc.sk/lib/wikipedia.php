<?php
declare(strict_types=1);

/**
 * Wikidata / Wikipedia helpers: celebrity autocomplete + death poll.
 *
 * Illness filter is soft (P1050 blocked IDs only). Prefer returning living
 * people with age over over-filtering — keyword/description filters were
 * wiping short-prefix results.
 */

const TIPY_WIKI_UA = "mudrc-tipy/0.2 (https://tipy.mudrc.sk; tipy@mudrc.sk)";

function tipy_wiki_headers(): array {
  return [
    "User-Agent: " . TIPY_WIKI_UA,
    "Accept: application/json",
  ];
}

function tipy_parse_wikidata_time(?string $time): ?string {
  if (!$time) {
    return null;
  }
  if (!preg_match('/([+-]?\d+)-(\d{2})-(\d{2})/', $time, $m)) {
    return null;
  }
  $year = ltrim($m[1], "+");
  return sprintf("%s-%s-%s", $year, $m[2], $m[3]);
}

function tipy_age_from_birth(?string $iso): ?int {
  if (!$iso || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $iso)) {
    return null;
  }
  try {
    $birth = new DateTimeImmutable($iso);
    $now = new DateTimeImmutable("now");
    return (int) $birth->diff($now)->y;
  } catch (Throwable $e) {
    return null;
  }
}

/** Hard-coded cancer / terminal-illness Wikidata IDs (soft P1050 filter). */
function tipy_blocked_condition_ids(): array {
  return [
    "Q12078" => true, // cancer
    "Q189588" => true, // lung cancer
    "Q128581" => true, // breast cancer
    "Q181257" => true, // prostate cancer
    "Q212961" => true, // colorectal cancer
    "Q208414" => true, // pancreatic cancer
    "Q172341" => true, // ovarian cancer
    "Q207847" => true, // liver cancer
    "Q29496" => true, // leukemia
    "Q208569" => true, // non-Hodgkin lymphoma
    "Q1134484" => true, // terminal illness
  ];
}

function tipy_entity_is_human(array $entity): bool {
  foreach ($entity["claims"]["P31"] ?? [] as $c) {
    $id = $c["mainsnak"]["datavalue"]["value"]["id"] ?? null;
    if ($id === "Q5") {
      return true;
    }
  }
  return false;
}

function tipy_entity_has_death(array $entity): bool {
  return !empty($entity["claims"]["P570"]);
}

function tipy_entity_birth_iso(array $entity): ?string {
  $time = $entity["claims"]["P569"][0]["mainsnak"]["datavalue"]["value"]["time"] ?? null;
  return tipy_parse_wikidata_time(is_string($time) ? $time : null);
}

/** Soft: only explicit P1050 claims pointing at blocked disease IDs. */
function tipy_entity_looks_terminally_ill(array $entity): bool {
  $blocked = tipy_blocked_condition_ids();
  foreach ($entity["claims"]["P1050"] ?? [] as $c) {
    $id = $c["mainsnak"]["datavalue"]["value"]["id"] ?? null;
    if ($id && isset($blocked[$id])) {
      return true;
    }
  }
  return false;
}

function tipy_entity_display_name(array $entity, string $fallback = ""): string {
  return (string) (
    $entity["labels"]["sk"]["value"]
    ?? $entity["labels"]["en"]["value"]
    ?? $fallback
  );
}

function tipy_wikidata_get_entities(array $ids): array {
  $ids = array_values(array_unique(array_filter($ids)));
  if (!$ids) {
    return [];
  }
  $out = [];
  foreach (array_chunk($ids, 40) as $chunk) {
    $url = "https://www.wikidata.org/w/api.php?" . http_build_query([
      "action" => "wbgetentities",
      "ids" => implode("|", $chunk),
      "props" => "claims|labels|descriptions",
      "languages" => "sk|en",
      "format" => "json",
    ]);
    $res = tipy_http_get_json($url, tipy_wiki_headers());
    $entities = $res["data"]["entities"] ?? [];
    if (is_array($entities)) {
      foreach ($entities as $id => $ent) {
        $out[$id] = $ent;
      }
    }
  }
  return $out;
}

/** Wikipedia OpenSearch → list of article titles (people-friendly UX). */
function tipy_wikipedia_opensearch(string $q, string $lang, int $limit = 10): array {
  $host = $lang === "sk" ? "sk.wikipedia.org" : "en.wikipedia.org";
  $url = "https://{$host}/w/api.php?" . http_build_query([
    "action" => "opensearch",
    "search" => $q,
    "limit" => (string) $limit,
    "namespace" => "0",
    "format" => "json",
  ]);
  $res = tipy_http_get_json($url, tipy_wiki_headers());
  $titles = $res["data"][1] ?? [];
  return is_array($titles) ? array_values(array_filter(array_map("strval", $titles))) : [];
}

/** Map Wikipedia titles → Wikidata Q-ids. */
function tipy_wikipedia_titles_to_wikidata(array $titles, string $lang): array {
  $titles = array_values(array_unique(array_filter($titles)));
  if (!$titles) {
    return [];
  }
  $host = $lang === "sk" ? "sk.wikipedia.org" : "en.wikipedia.org";
  $url = "https://{$host}/w/api.php?" . http_build_query([
    "action" => "query",
    "prop" => "pageprops",
    "ppprop" => "wikibase_item",
    "redirects" => "1",
    "titles" => implode("|", $titles),
    "format" => "json",
  ]);
  $res = tipy_http_get_json($url, tipy_wiki_headers());
  $pages = $res["data"]["query"]["pages"] ?? [];
  $ids = [];
  if (is_array($pages)) {
    foreach ($pages as $page) {
      $wid = $page["pageprops"]["wikibase_item"] ?? null;
      if (is_string($wid) && $wid !== "") {
        $ids[] = $wid;
      }
    }
  }
  return $ids;
}

/** Wikidata Cirrus: humans without death date. */
function tipy_wikidata_cirrus_humans(string $q, int $limit = 15): array {
  $q = trim($q);
  if (strlen($q) < 2) {
    return [];
  }
  $srsearch = $q . " haswbstatement:P31=Q5 -haswbstatement:P570";
  $url = "https://www.wikidata.org/w/api.php?" . http_build_query([
    "action" => "query",
    "list" => "search",
    "srsearch" => $srsearch,
    "srlimit" => (string) $limit,
    "format" => "json",
  ]);
  $res = tipy_http_get_json($url, tipy_wiki_headers());
  $rows = $res["data"]["query"]["search"] ?? [];
  $ids = [];
  if (is_array($rows)) {
    foreach ($rows as $row) {
      $title = (string) ($row["title"] ?? "");
      if (preg_match('/^Q\d+$/', $title)) {
        $ids[] = $title;
      }
    }
  }
  return $ids;
}

/** Classic wbsearchentities (sk + en), returns hit rows. */
function tipy_wikidata_search_raw(string $q, int $limit = 12, string $lang = "en"): array {
  $q = trim($q);
  if (strlen($q) < 2) {
    return [];
  }
  $url = "https://www.wikidata.org/w/api.php?" . http_build_query([
    "action" => "wbsearchentities",
    "search" => $q,
    "language" => $lang,
    "uselang" => $lang,
    "type" => "item",
    "limit" => (string) $limit,
    "format" => "json",
  ]);
  $res = tipy_http_get_json($url, tipy_wiki_headers());
  $rows = $res["data"]["search"] ?? [];
  return is_array($rows) ? $rows : [];
}

/**
 * Autocomplete: living humans with age.
 * Sources: Wikipedia OpenSearch (sk+en) → Wikidata, plus Cirrus human search.
 *
 * @return list<array{wikidataId:string,name:string,age:?int,birthDate:?string,description:?string,occupied:bool}>
 */
function tipy_celebrity_autocomplete(string $q, array $takenIds = []): array {
  $q = trim($q);
  if (strlen($q) < 2) {
    return [];
  }

  $orderedIds = [];
  $pushIds = static function (array $ids) use (&$orderedIds) {
    foreach ($ids as $id) {
      $id = (string) $id;
      if ($id === "" || isset($orderedIds[$id])) {
        continue;
      }
      $orderedIds[$id] = true;
    }
  };

  // 1) Wikipedia opensearch — best UX for partial celebrity names ("dav" → David Beckham…)
  try {
    $skTitles = tipy_wikipedia_opensearch($q, "sk", 10);
    $enTitles = tipy_wikipedia_opensearch($q, "en", 10);
    $pushIds(tipy_wikipedia_titles_to_wikidata($skTitles, "sk"));
    $pushIds(tipy_wikipedia_titles_to_wikidata($enTitles, "en"));
  } catch (Throwable $e) {
    // continue with other sources
  }

  // 2) Wikidata Cirrus: living humans only
  try {
    $pushIds(tipy_wikidata_cirrus_humans($q, 15));
  } catch (Throwable $e) {
  }

  // 3) Fallback wbsearchentities en+sk
  try {
    foreach (["en", "sk"] as $lang) {
      foreach (tipy_wikidata_search_raw($q, 10, $lang) as $h) {
        if (!empty($h["id"])) {
          $pushIds([(string) $h["id"]]);
        }
      }
    }
  } catch (Throwable $e) {
  }

  $ids = array_keys($orderedIds);
  if (!$ids) {
    return [];
  }

  // Cap entity fetch
  $ids = array_slice($ids, 0, 30);
  $entities = tipy_wikidata_get_entities($ids);

  $rank = array_flip($ids); // preserve Wikipedia/Cirrus relevance order
  $candidates = [];
  foreach ($ids as $id) {
    if (empty($entities[$id]) || !empty($entities[$id]["missing"])) {
      continue;
    }
    $ent = $entities[$id];
    if (!tipy_entity_is_human($ent)) {
      continue;
    }
    if (tipy_entity_has_death($ent)) {
      continue;
    }
    // Soft illness: only if we already have plenty of results, skip ill ones;
    // never let illness filter empty the list alone for short queries.
    $ill = tipy_entity_looks_terminally_ill($ent);
    $birth = tipy_entity_birth_iso($ent);
    $age = tipy_age_from_birth($birth);
    $name = tipy_entity_display_name($ent, $id);
    if ($name === "" || $name === $id) {
      continue;
    }
    $desc = (string) (
      $ent["descriptions"]["sk"]["value"]
      ?? $ent["descriptions"]["en"]["value"]
      ?? ""
    );
    $candidates[] = [
      "wikidataId" => $id,
      "name" => $name,
      "age" => $age,
      "birthDate" => $birth,
      "description" => $desc !== "" ? $desc : null,
      "occupied" => !empty($takenIds[$id]),
      "_ill" => $ill,
      "_hasAge" => $age !== null,
      "_rank" => (int) ($rank[$id] ?? 999),
    ];
  }

  // Prefer known age lightly; keep search relevance order (not A–Z).
  $healthy = array_values(array_filter($candidates, static fn($c) => empty($c["_ill"])));
  $pool = count($healthy) >= 3 ? $healthy : $candidates;

  usort($pool, static function ($a, $b) {
    // Mild boost for known age, then original relevance rank
    $aScore = $a["_rank"] - ($a["_hasAge"] ? 0.5 : 0);
    $bScore = $b["_rank"] - ($b["_hasAge"] ? 0.5 : 0);
    if ($aScore === $bScore) {
      return 0;
    }
    return $aScore < $bScore ? -1 : 1;
  });

  $out = [];
  foreach ($pool as $c) {
    unset($c["_ill"], $c["_hasAge"], $c["_rank"]);
    $out[] = $c;
    if (count($out) >= 8) {
      break;
    }
  }
  return $out;
}

function tipy_locked_wikidata_ids(array $store): array {
  $ids = [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
      $ids[] = $p["wikidataId"];
    }
  }
  return array_values(array_unique($ids));
}

/** @return array{checked:int, newlyDead:array, error?:string} */
function tipy_poll_wikidata_deaths(array $store): array {
  $ids = tipy_locked_wikidata_ids($store);
  try {
    $deaths = tipy_fetch_death_dates($ids);
    $newly = [];
    $nameById = [];
    foreach ($store["entries"] as $entry) {
      foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
        $nameById[$p["wikidataId"]] = $p["name"];
      }
    }
    foreach ($deaths as $wid => $deathDate) {
      if (!empty($store["deaths"][$wid])) {
        continue;
      }
      $newly[] = [
        "wikidataId" => $wid,
        "name" => $nameById[$wid] ?? $wid,
        "deathDate" => $deathDate,
      ];
    }
    return ["checked" => count($ids), "newlyDead" => $newly];
  } catch (Throwable $e) {
    return ["checked" => count($ids), "newlyDead" => [], "error" => $e->getMessage()];
  }
}

function tipy_fetch_death_dates(array $wikidataIds): array {
  $out = [];
  $wikidataIds = array_values(array_unique(array_filter($wikidataIds)));
  if (!$wikidataIds) {
    return $out;
  }
  foreach (array_chunk($wikidataIds, 40) as $chunk) {
    $entities = tipy_wikidata_get_entities($chunk);
    foreach ($entities as $id => $entity) {
      $time = $entity["claims"]["P570"][0]["mainsnak"]["datavalue"]["value"]["time"] ?? null;
      $iso = tipy_parse_wikidata_time(is_string($time) ? $time : null);
      if ($iso) {
        $out[$id] = $iso;
      }
    }
  }
  return $out;
}
