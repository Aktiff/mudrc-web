<?php
declare(strict_types=1);

/**
 * Wikidata / Wikipedia helpers: fast celebrity autocomplete + death poll.
 *
 * Autocomplete path: parallel Wikipedia OpenSearch (sk+en) → parallel Q-id
 * resolve → one wbgetentities. File cache ~2h. Soft P1050 illness filter.
 */

const TIPY_WIKI_UA = "mudrc-tipy/0.2 (https://tipy.mudrc.sk; tipy@mudrc.sk)";
const TIPY_SEARCH_CACHE_TTL = 7200; // 2 hours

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

function tipy_blocked_condition_ids(): array {
  return [
    "Q12078" => true,
    "Q189588" => true,
    "Q128581" => true,
    "Q181257" => true,
    "Q212961" => true,
    "Q208414" => true,
    "Q172341" => true,
    "Q207847" => true,
    "Q29496" => true,
    "Q208569" => true,
    "Q1134484" => true,
  ];
}

function tipy_entity_is_human(array $entity): bool {
  foreach ($entity["claims"]["P31"] ?? [] as $c) {
    if (($c["mainsnak"]["datavalue"]["value"]["id"] ?? null) === "Q5") {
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

function tipy_search_cache_dir(): string {
  global $TIPY_DATA;
  return $TIPY_DATA . "/cache";
}

function tipy_search_cache_key(string $q): string {
  $norm = function_exists("mb_strtolower") ? mb_strtolower(trim($q), "UTF-8") : strtolower(trim($q));
  return "ac-" . md5($norm);
}

function tipy_search_cache_get(string $q): ?array {
  $path = tipy_search_cache_dir() . "/" . tipy_search_cache_key($q) . ".json";
  if (!is_file($path)) {
    return null;
  }
  if (filemtime($path) + TIPY_SEARCH_CACHE_TTL < time()) {
    @unlink($path);
    return null;
  }
  $raw = json_decode((string) file_get_contents($path), true);
  return is_array($raw) && isset($raw["results"]) && is_array($raw["results"]) ? $raw["results"] : null;
}

function tipy_search_cache_set(string $q, array $results): void {
  $dir = tipy_search_cache_dir();
  if (!is_dir($dir)) {
    @mkdir($dir, 0750, true);
  }
  $path = $dir . "/" . tipy_search_cache_key($q) . ".json";
  $tmp = $path . ".tmp." . getmypid();
  $json = json_encode(["t" => time(), "q" => $q, "results" => $results], JSON_UNESCAPED_UNICODE);
  if ($json === false) {
    return;
  }
  if (@file_put_contents($tmp, $json, LOCK_EX) !== false) {
    @rename($tmp, $path);
  } else {
    @unlink($tmp);
  }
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
    $res = tipy_http_get_json($url, tipy_wiki_headers(), 10);
    $entities = $res["data"]["entities"] ?? [];
    if (is_array($entities)) {
      foreach ($entities as $id => $ent) {
        $out[$id] = $ent;
      }
    }
  }
  return $out;
}

function tipy_opensearch_url(string $q, string $lang, int $limit): string {
  $host = $lang === "sk" ? "sk.wikipedia.org" : "en.wikipedia.org";
  return "https://{$host}/w/api.php?" . http_build_query([
    "action" => "opensearch",
    "search" => $q,
    "limit" => (string) $limit,
    "namespace" => "0",
    "format" => "json",
  ]);
}

function tipy_titles_resolve_url(array $titles, string $lang): string {
  $host = $lang === "sk" ? "sk.wikipedia.org" : "en.wikipedia.org";
  return "https://{$host}/w/api.php?" . http_build_query([
    "action" => "query",
    "prop" => "pageprops",
    "ppprop" => "wikibase_item",
    "redirects" => "1",
    "titles" => implode("|", $titles),
    "format" => "json",
  ]);
}

function tipy_cirrus_url(string $q, int $limit): string {
  return "https://www.wikidata.org/w/api.php?" . http_build_query([
    "action" => "query",
    "list" => "search",
    "srsearch" => $q . " haswbstatement:P31=Q5 -haswbstatement:P570",
    "srlimit" => (string) $limit,
    "format" => "json",
  ]);
}

function tipy_parse_opensearch_titles(array $res): array {
  $titles = $res["data"][1] ?? [];
  return is_array($titles) ? array_values(array_filter(array_map("strval", $titles))) : [];
}

function tipy_parse_resolved_ids(array $res): array {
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

function tipy_parse_cirrus_ids(array $res): array {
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

function tipy_entities_to_results(array $ids, array $entities, array $takenIds): array {
  $rank = array_flip($ids);
  $candidates = [];
  foreach ($ids as $id) {
    if (empty($entities[$id]) || !empty($entities[$id]["missing"])) {
      continue;
    }
    $ent = $entities[$id];
    if (!tipy_entity_is_human($ent) || tipy_entity_has_death($ent)) {
      continue;
    }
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

  $healthy = array_values(array_filter($candidates, static fn($c) => empty($c["_ill"])));
  $pool = count($healthy) >= 3 ? $healthy : $candidates;
  usort($pool, static function ($a, $b) {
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

/**
 * Fast autocomplete: parallel wiki → resolve → entities (+ optional cirrus).
 *
 * @return list<array{wikidataId:string,name:string,age:?int,birthDate:?string,description:?string,occupied:bool}>
 */
function tipy_celebrity_autocomplete(string $q, array $takenIds = []): array {
  $q = trim($q);
  if (strlen($q) < 2) {
    return [];
  }

  $cached = tipy_search_cache_get($q);
  if ($cached !== null) {
    foreach ($cached as &$row) {
      $row["occupied"] = !empty($takenIds[$row["wikidataId"] ?? ""]);
    }
    unset($row);
    return $cached;
  }

  $headers = tipy_wiki_headers();
  $orderedIds = [];
  $pushIds = static function (array $ids) use (&$orderedIds) {
    foreach ($ids as $id) {
      $id = (string) $id;
      if ($id !== "" && !isset($orderedIds[$id])) {
        $orderedIds[$id] = true;
      }
    }
  };

  // Wave 1: parallel OpenSearch sk + en (limit 8 each)
  $wave1 = tipy_http_get_json_multi([
    "sk" => tipy_opensearch_url($q, "sk", 8),
    "en" => tipy_opensearch_url($q, "en", 8),
  ], $headers, 8);

  $skTitles = tipy_parse_opensearch_titles($wave1["sk"] ?? ["data" => []]);
  $enTitles = tipy_parse_opensearch_titles($wave1["en"] ?? ["data" => []]);

  // Wave 2: parallel title → Wikidata resolve
  $resolveUrls = [];
  if ($skTitles) {
    $resolveUrls["sk"] = tipy_titles_resolve_url($skTitles, "sk");
  }
  if ($enTitles) {
    $resolveUrls["en"] = tipy_titles_resolve_url($enTitles, "en");
  }
  if ($resolveUrls) {
    $wave2 = tipy_http_get_json_multi($resolveUrls, $headers, 8);
    if (!empty($wave2["sk"])) {
      $pushIds(tipy_parse_resolved_ids($wave2["sk"]));
    }
    if (!empty($wave2["en"])) {
      $pushIds(tipy_parse_resolved_ids($wave2["en"]));
    }
  }

  $ids = array_slice(array_keys($orderedIds), 0, 16);
  $entities = tipy_wikidata_get_entities($ids);
  $out = tipy_entities_to_results($ids, $entities, $takenIds);

  // Optional boost: if too few living hits, one parallel cirrus fill
  if (count($out) < 4) {
    $cirrus = tipy_http_get_json(tipy_cirrus_url($q, 12), $headers, 8);
    $extra = tipy_parse_cirrus_ids($cirrus);
    $pushIds($extra);
    $ids = array_slice(array_keys($orderedIds), 0, 20);
    $entities = tipy_wikidata_get_entities($ids);
    $out = tipy_entities_to_results($ids, $entities, $takenIds);
  }

  // Cache without per-user occupied
  $toCache = [];
  foreach ($out as $row) {
    $copy = $row;
    $copy["occupied"] = false;
    $toCache[] = $copy;
  }
  tipy_search_cache_set($q, $toCache);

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
