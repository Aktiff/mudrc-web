<?php
declare(strict_types=1);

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

function tipy_celebrities_to_watch(array $store): array {
  $locked = [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    foreach (tipy_normalize_ids($entry["celebrityIds"] ?? []) as $id) {
      $locked[$id] = true;
    }
  }
  $pool = [];
  foreach ($store["celebrities"] as $c) {
    $id = (string) ($c["id"] ?? "");
    if ($id === "" || empty($c["alive"]) || empty($c["wikidataId"])) {
      continue;
    }
    if ($locked && empty($locked[$id])) {
      continue;
    }
    $pool[] = $c;
  }
  // If nobody locked yet, still allow polling seed with wikidata (smoke).
  if (!$pool && !$locked) {
    foreach ($store["celebrities"] as $c) {
      if (!empty($c["alive"]) && !empty($c["wikidataId"])) {
        $pool[] = $c;
      }
    }
  }
  return $pool;
}

function tipy_fetch_death_dates(array $wikidataIds): array {
  $out = [];
  $wikidataIds = array_values(array_unique(array_filter($wikidataIds)));
  if (!$wikidataIds) {
    return $out;
  }
  $chunks = array_chunk($wikidataIds, 40);
  foreach ($chunks as $chunk) {
    $url = "https://www.wikidata.org/w/api.php?" . http_build_query([
      "action" => "wbgetentities",
      "ids" => implode("|", $chunk),
      "props" => "claims",
      "format" => "json",
    ]);
    $res = tipy_http_get_json($url, [
      "User-Agent: mudrc-tipy/0.1 (tipy.mudrc.sk; contact@mudrc.sk)",
    ]);
    $entities = $res["data"]["entities"] ?? [];
    if (!is_array($entities)) {
      continue;
    }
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

/** @return array{checked:int, newlyDead:array, error?:string} */
function tipy_poll_wikidata_deaths(array $store): array {
  $watch = tipy_celebrities_to_watch($store);
  $ids = [];
  foreach ($watch as $c) {
    $ids[] = (string) $c["wikidataId"];
  }
  try {
    $deaths = tipy_fetch_death_dates($ids);
    $newly = [];
    foreach ($watch as $c) {
      $wid = (string) $c["wikidataId"];
      if (!isset($deaths[$wid])) {
        continue;
      }
      $newly[] = [
        "celebrityId" => $c["id"],
        "name" => $c["name"],
        "deathDate" => $deaths[$wid],
        "wikidataId" => $wid,
      ];
    }
    return ["checked" => count($watch), "newlyDead" => $newly];
  } catch (Throwable $e) {
    return ["checked" => count($watch), "newlyDead" => [], "error" => $e->getMessage()];
  }
}
