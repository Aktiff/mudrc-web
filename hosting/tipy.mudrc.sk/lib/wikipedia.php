<?php
declare(strict_types=1);

/**
 * Wikidata helpers: search, living humans with age, best-effort terminal-illness filter.
 *
 * Limits (documented): P1050 is incomplete; many public figures lack medical claims.
 * Keyword matching on labels/descriptions is heuristic and can false-positive/negative.
 */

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

function tipy_illness_keywords(): array {
  return [
    "cancer", "carcinoma", "leukemia", "leukaemia", "lymphoma", "melanoma", "tumor", "tumour",
    "metastat", "oncolog", "chemotherap", "terminal", "hospice",
    "rakovina", "nádor", "nador", "leukémia", "leukemia", "lymfóm", "lymfom", "melanóm",
    "onkol", "chemoterapi", "terminál", "terminal",
  ];
}

function tipy_text_looks_ill(string $text): bool {
  $t = function_exists("mb_strtolower") ? mb_strtolower($text, "UTF-8") : strtolower($text);
  foreach (tipy_illness_keywords() as $kw) {
    if ($kw !== "" && strpos($t, $kw) !== false) {
      return true;
    }
  }
  return false;
}

/** Hard-coded common cancer / serious disease entity IDs (best-effort). */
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
    "Q208414" => true,
    "Q29496" => true, // leukemia
    "Q208414" => true,
    "Q208569" => true, // non-Hodgkin lymphoma
    "Q1134484" => true, // terminal illness
  ];
}

function tipy_entity_is_human(array $entity): bool {
  $claims = $entity["claims"]["P31"] ?? [];
  foreach ($claims as $c) {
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

function tipy_entity_looks_terminally_ill(array $entity, array $labelById = []): bool {
  $blocked = tipy_blocked_condition_ids();
  foreach ($entity["claims"]["P1050"] ?? [] as $c) {
    $id = $c["mainsnak"]["datavalue"]["value"]["id"] ?? null;
    if ($id && isset($blocked[$id])) {
      return true;
    }
    if ($id && isset($labelById[$id]) && tipy_text_looks_ill((string) $labelById[$id])) {
      return true;
    }
  }
  // Soft: description
  $desc = (string) ($entity["descriptions"]["en"]["value"] ?? "");
  $descSk = (string) ($entity["descriptions"]["sk"]["value"] ?? "");
  if (tipy_text_looks_ill($desc) || tipy_text_looks_ill($descSk)) {
    return true;
  }
  return false;
}

function tipy_wikidata_search_raw(string $q, int $limit = 12): array {
  $q = trim($q);
  if (strlen($q) < 2) {
    return [];
  }
  $url = "https://www.wikidata.org/w/api.php?" . http_build_query([
    "action" => "wbsearchentities",
    "search" => $q,
    "language" => "sk",
    "uselang" => "sk",
    "type" => "item",
    "limit" => (string) $limit,
    "format" => "json",
  ]);
  $res = tipy_http_get_json($url, [
    "User-Agent: mudrc-tipy/0.1 (tipy.mudrc.sk; contact@mudrc.sk)",
  ]);
  $rows = $res["data"]["search"] ?? [];
  return is_array($rows) ? $rows : [];
}

function tipy_wikidata_get_entities(array $ids): array {
  $ids = array_values(array_unique(array_filter($ids)));
  if (!$ids) {
    return [];
  }
  $url = "https://www.wikidata.org/w/api.php?" . http_build_query([
    "action" => "wbgetentities",
    "ids" => implode("|", $ids),
    "props" => "claims|labels|descriptions",
    "languages" => "sk|en",
    "format" => "json",
  ]);
  $res = tipy_http_get_json($url, [
    "User-Agent: mudrc-tipy/0.1 (tipy.mudrc.sk; contact@mudrc.sk)",
  ]);
  $entities = $res["data"]["entities"] ?? [];
  return is_array($entities) ? $entities : [];
}

function tipy_entity_display_name(array $entity, string $fallback = ""): string {
  return (string) (
    $entity["labels"]["sk"]["value"]
    ?? $entity["labels"]["en"]["value"]
    ?? $fallback
  );
}

/**
 * Autocomplete: living humans with age; exclude dead + best-effort illness.
 *
 * @return list<array{wikidataId:string,name:string,age:?int,birthDate:?string,description:?string,occupied:bool}>
 */
function tipy_celebrity_autocomplete(string $q, array $takenIds = []): array {
  $hits = tipy_wikidata_search_raw($q, 14);
  if (!$hits) {
    return [];
  }
  $ids = [];
  foreach ($hits as $h) {
    if (!empty($h["id"])) {
      $ids[] = $h["id"];
    }
  }
  $entities = tipy_wikidata_get_entities($ids);

  // Collect P1050 ids for label fetch
  $condIds = [];
  foreach ($entities as $ent) {
    foreach ($ent["claims"]["P1050"] ?? [] as $c) {
      $cid = $c["mainsnak"]["datavalue"]["value"]["id"] ?? null;
      if ($cid) {
        $condIds[] = $cid;
      }
    }
  }
  $condEntities = tipy_wikidata_get_entities(array_slice(array_unique($condIds), 0, 40));
  $condLabels = [];
  foreach ($condEntities as $cid => $cent) {
    $condLabels[$cid] = tipy_entity_display_name($cent, $cid);
  }

  $out = [];
  foreach ($hits as $h) {
    $id = (string) ($h["id"] ?? "");
    if ($id === "" || empty($entities[$id])) {
      continue;
    }
    $ent = $entities[$id];
    if (!empty($ent["missing"])) {
      continue;
    }
    if (!tipy_entity_is_human($ent)) {
      continue;
    }
    if (tipy_entity_has_death($ent)) {
      continue;
    }
    if (tipy_entity_looks_terminally_ill($ent, $condLabels)) {
      continue;
    }
    $birth = tipy_entity_birth_iso($ent);
    $age = tipy_age_from_birth($birth);
    // Prefer people with known age; still allow if birth missing but human+alive
    $name = tipy_entity_display_name($ent, (string) ($h["label"] ?? $id));
    $desc = (string) ($h["description"] ?? $ent["descriptions"]["sk"]["value"] ?? $ent["descriptions"]["en"]["value"] ?? "");
    if ($desc !== "" && tipy_text_looks_ill($desc)) {
      continue;
    }
    $out[] = [
      "wikidataId" => $id,
      "name" => $name,
      "age" => $age,
      "birthDate" => $birth,
      "description" => $desc !== "" ? $desc : null,
      "occupied" => !empty($takenIds[$id]),
    ];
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
