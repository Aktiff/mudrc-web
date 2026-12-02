<?php
declare(strict_types=1);

/**
 * Wikidata / Wikipedia helpers: celebrity autocomplete + death poll.
 *
 * Ranking: name-match quality (exact / full-name first), not wiki fame.
 * Descriptions: prefer Slovak; light EN→SK gloss for common bios.
 * Illness: stronger P1050 + keyword filter (cancer / terminal).
 */

const TIPY_WIKI_UA = "mudrc-tipy/0.3 (https://tipy.mudrc.sk; tipy@mudrc.sk)";
const TIPY_SEARCH_CACHE_TTL = 7200;
const TIPY_SEARCH_CACHE_VER = "ac3"; // bump when ranking/filter/desc change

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

function tipy_str_lower(string $s): string {
  if (function_exists("mb_strtolower")) {
    return mb_strtolower($s, "UTF-8");
  }
  return strtolower($s);
}

/** Normalize for name matching: lower, strip diacritics-ish, collapse spaces/punct. */
function tipy_norm_name(string $s): string {
  $s = tipy_str_lower(trim($s));
  if (function_exists("iconv")) {
    $t = @iconv("UTF-8", "ASCII//TRANSLIT//IGNORE", $s);
    if (is_string($t) && $t !== "") {
      $s = tipy_str_lower($t);
    }
  }
  $s = preg_replace('/[^\p{L}\p{N}\s]+/u', " ", $s) ?? $s;
  $s = preg_replace('/\s+/u', " ", $s) ?? $s;
  return trim($s);
}

/**
 * Lower = better. Exact full name beat fame/wiki order.
 */
function tipy_name_match_score(string $q, string $name): float {
  $qn = tipy_norm_name($q);
  $nn = tipy_norm_name($name);
  if ($qn === "" || $nn === "") {
    return 50.0;
  }
  if ($nn === $qn) {
    return 0.0;
  }
  if (strpos($nn, $qn) === 0) {
    return 1.0;
  }
  $qTokens = preg_split('/\s+/', $qn, -1, PREG_SPLIT_NO_EMPTY) ?: [];
  $nTokens = preg_split('/\s+/', $nn, -1, PREG_SPLIT_NO_EMPTY) ?: [];
  if ($qTokens && count($qTokens) <= count($nTokens)) {
    $ordered = true;
    for ($i = 0; $i < count($qTokens); $i++) {
      if (strpos($nTokens[$i], $qTokens[$i]) !== 0) {
        $ordered = false;
        break;
      }
    }
    if ($ordered) {
      return count($qTokens) === count($nTokens) ? 0.5 : 2.0;
    }
    $allPrefix = true;
    foreach ($qTokens as $qt) {
      $hit = false;
      foreach ($nTokens as $nt) {
        if (strpos($nt, $qt) === 0) {
          $hit = true;
          break;
        }
      }
      if (!$hit) {
        $allPrefix = false;
        break;
      }
    }
    if ($allPrefix) {
      return 3.0;
    }
  }
  if (strpos($nn, $qn) !== false) {
    return 5.0;
  }
  // token overlap ratio
  $hits = 0;
  foreach ($qTokens as $qt) {
    foreach ($nTokens as $nt) {
      if (strpos($nt, $qt) === 0 || strpos($qt, $nt) === 0) {
        $hits++;
        break;
      }
    }
  }
  if ($qTokens && $hits > 0) {
    return 8.0 + (1.0 - ($hits / count($qTokens))) * 10.0;
  }
  return 40.0;
}

/** Cancer / terminal / clearly life-shortening Wikidata condition IDs. */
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
    "Q938205" => true, // stomach cancer
    "Q324334" => true, // esophageal cancer
    "Q324695" => true, // bladder cancer
    "Q180228" => true, // kidney cancer
    "Q18123741" => true, // brain cancer
    "Q29496" => true, // leukemia
    "Q190805" => true, // lymphoma
    "Q208569" => true, // non-Hodgkin lymphoma
    "Q264118" => true, // Hodgkin lymphoma
    "Q180614" => true, // multiple myeloma
    "Q188874" => true, // melanoma
    "Q1134484" => true, // terminal illness
    "Q11085" => true, // Parkinson's disease
    "Q11049" => true, // Alzheimer's disease
    "Q82752" => true, // ALS / motor neuron disease
    "Q12199" => true, // HIV/AIDS
    "Q226649" => true, // cirrhosis
    "Q181754" => true, // heart failure
    "Q188805" => true, // chronic kidney disease
    "Q199804" => true, // COPD
  ];
}

function tipy_illness_keywords(): array {
  return [
    "cancer", "carcinoma", "leukemia", "leukaemia", "lymphoma", "melanoma", "myeloma",
    "tumor", "tumour", "metastat", "oncolog", "chemotherap", "terminal illness", "hospice",
    "pancreatic cancer", "lung cancer", "breast cancer", "prostate cancer",
    "als", "amyotrophic", "motor neurone", "motor neuron",
    "rakovina", "nador", "nádor", "leukemia", "leukémia", "lymfom", "lymfóm", "melanom", "melanóm",
    "onkol", "chemoterapi", "termináln", "terminaln", "hospic",
    "cirhóza", "cirhoza", "alzheim", "parkinson",
  ];
}

function tipy_text_looks_ill(string $text): bool {
  $t = tipy_str_lower($text);
  // Avoid false positive on short "als" inside other words: word-ish check for tiny tokens
  foreach (tipy_illness_keywords() as $kw) {
    if ($kw === "") {
      continue;
    }
    if (strlen($kw) <= 3) {
      if (preg_match('/(^|[^a-z0-9])' . preg_quote($kw, '/') . '([^a-z0-9]|$)/', $t)) {
        return true;
      }
    } elseif (strpos($t, $kw) !== false) {
      return true;
    }
  }
  return false;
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

function tipy_entity_p1050_ids(array $entity): array {
  $ids = [];
  foreach ($entity["claims"]["P1050"] ?? [] as $c) {
    $id = $c["mainsnak"]["datavalue"]["value"]["id"] ?? null;
    if (is_string($id) && $id !== "") {
      $ids[] = $id;
    }
  }
  return $ids;
}

/**
 * Stronger illness signal: blocked P1050 IDs, condition labels, bio keywords.
 *
 * @param array<string,string> $condLabels
 */
function tipy_entity_looks_terminally_ill(array $entity, array $condLabels = [], string $desc = ""): bool {
  $blocked = tipy_blocked_condition_ids();
  foreach (tipy_entity_p1050_ids($entity) as $id) {
    if (isset($blocked[$id])) {
      return true;
    }
    if (isset($condLabels[$id]) && tipy_text_looks_ill($condLabels[$id])) {
      return true;
    }
  }
  if ($desc !== "" && tipy_text_looks_ill($desc)) {
    return true;
  }
  $en = (string) ($entity["descriptions"]["en"]["value"] ?? "");
  $sk = (string) ($entity["descriptions"]["sk"]["value"] ?? "");
  if (($en !== "" && tipy_text_looks_ill($en)) || ($sk !== "" && tipy_text_looks_ill($sk))) {
    return true;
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

/** Light EN→SK gloss for common Wikidata bio phrases. */
function tipy_description_to_sk(?string $sk, ?string $en): ?string {
  $sk = $sk !== null ? trim($sk) : "";
  if ($sk !== "") {
    return $sk;
  }
  $en = $en !== null ? trim($en) : "";
  if ($en === "") {
    return null;
  }
  $map = [
    "association football player" => "futbalista",
    "college president" => "vysokoškolský funkcionár",
    "university president" => "rektora univerzity",
    "television actor" => "televízny herec",
    "film director" => "filmový režisér",
    "film actor" => "filmový herec",
    "ice hockey player" => "hokejista",
    "basketball player" => "basketbalista",
    "soccer player" => "futbalista",
    "football player" => "futbalista",
    "tennis player" => "tenista",
    "comics artist" => "komiksový kresliar",
    "comic artist" => "komiksový kresliar",
    "naturalist" => "prírodovedec",
    "playwright" => "dramatik",
    "filmmaker" => "filmový tvorca",
    "new zealand" => "novozélandský",
    "american" => "americký",
    "british" => "britský",
    "english" => "anglický",
    "scottish" => "škótsky",
    "irish" => "írsky",
    "canadian" => "kanadský",
    "australian" => "austrálsky",
    "french" => "francúzsky",
    "german" => "nemecký",
    "italian" => "taliansky",
    "spanish" => "španielsky",
    "russian" => "ruský",
    "slovak" => "slovenský",
    "czech" => "český",
    "polish" => "poľský",
    "moroccan" => "marocký",
    "philosopher" => "filozof",
    "actress" => "herečka",
    "actor" => "herec",
    "singer" => "spevák",
    "songwriter" => "skladateľ",
    "musician" => "hudobník",
    "rapper" => "raper",
    "footballer" => "futbalista",
    "politician" => "politik",
    "senator" => "senátor",
    "president" => "prezident",
    "writer" => "spisovateľ",
    "author" => "autor",
    "journalist" => "novinár",
    "director" => "režisér",
    "comedian" => "komik",
    "businessperson" => "podnikateľ",
    "entrepreneur" => "podnikateľ",
    "scientist" => "vedec",
    "researcher" => "výskumník",
    "youtuber" => "youtuber",
  ];
  $out = tipy_str_lower($en);
  uksort($map, static fn($a, $b) => strlen($b) <=> strlen($a));
  foreach ($map as $from => $to) {
    $out = str_replace($from, $to, $out);
  }
  $out = str_replace([" and ", " & "], " a ", $out);
  $out = preg_replace('/\s*\([^)]*\d{4}[^)]*\)\s*/', " ", $out) ?? $out;
  $out = trim(preg_replace('/\s+/', " ", $out) ?? $out);
  if ($out === "") {
    return null;
  }
  // capitalize first letter
  if (function_exists("mb_strtoupper") && function_exists("mb_substr")) {
    $out = mb_strtoupper(mb_substr($out, 0, 1, "UTF-8"), "UTF-8") . mb_substr($out, 1, null, "UTF-8");
  } else {
    $out = ucfirst($out);
  }
  return $out;
}

function tipy_search_cache_dir(): string {
  global $TIPY_DATA;
  return $TIPY_DATA . "/cache";
}

function tipy_search_cache_key(string $q): string {
  $norm = tipy_str_lower(trim($q));
  return TIPY_SEARCH_CACHE_VER . "-" . md5($norm);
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

function tipy_entities_to_results(string $q, array $ids, array $entities, array $takenIds, array $condLabels = []): array {
  $wikiRank = array_flip($ids);
  $candidates = [];
  foreach ($ids as $id) {
    if (empty($entities[$id]) || !empty($entities[$id]["missing"])) {
      continue;
    }
    $ent = $entities[$id];
    if (!tipy_entity_is_human($ent) || tipy_entity_has_death($ent)) {
      continue;
    }
    $nameSk = (string) ($ent["labels"]["sk"]["value"] ?? "");
    $nameEn = (string) ($ent["labels"]["en"]["value"] ?? "");
    $name = $nameSk !== "" ? $nameSk : ($nameEn !== "" ? $nameEn : $id);
    if ($name === "" || $name === $id) {
      continue;
    }
    $descSk = (string) ($ent["descriptions"]["sk"]["value"] ?? "");
    $descEn = (string) ($ent["descriptions"]["en"]["value"] ?? "");
    $desc = tipy_description_to_sk($descSk !== "" ? $descSk : null, $descEn !== "" ? $descEn : null);

    // Stronger: always drop illness signals (never keep as fallback)
    if (tipy_entity_looks_terminally_ill($ent, $condLabels, ($descSk . " " . $descEn))) {
      continue;
    }

    $birth = tipy_entity_birth_iso($ent);
    $age = tipy_age_from_birth($birth);
    $match = min(
      tipy_name_match_score($q, $name),
      $nameEn !== "" ? tipy_name_match_score($q, $nameEn) : 99.0,
      $nameSk !== "" ? tipy_name_match_score($q, $nameSk) : 99.0
    );

    $candidates[] = [
      "wikidataId" => $id,
      "name" => $name,
      "age" => $age,
      "birthDate" => $birth,
      "description" => $desc,
      "occupied" => !empty($takenIds[$id]),
      "_match" => $match,
      "_hasAge" => $age !== null,
      "_wiki" => (int) ($wikiRank[$id] ?? 999),
    ];
  }

  usort($candidates, static function ($a, $b) {
    if ($a["_match"] !== $b["_match"]) {
      return $a["_match"] < $b["_match"] ? -1 : 1;
    }
    if ($a["_hasAge"] !== $b["_hasAge"]) {
      return $a["_hasAge"] ? -1 : 1;
    }
    if ($a["_wiki"] !== $b["_wiki"]) {
      return $a["_wiki"] <=> $b["_wiki"];
    }
    return strcmp($a["name"], $b["name"]);
  });

  $out = [];
  foreach ($candidates as $c) {
    unset($c["_match"], $c["_hasAge"], $c["_wiki"]);
    $out[] = $c;
    if (count($out) >= 8) {
      break;
    }
  }
  return $out;
}

/**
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

  // For multi-word queries (e.g. Ben Sasse), prefer exact wiki title hits: bump limits slightly
  $limit = preg_match('/\s/u', $q) ? 10 : 8;

  $wave1 = tipy_http_get_json_multi([
    "sk" => tipy_opensearch_url($q, "sk", $limit),
    "en" => tipy_opensearch_url($q, "en", $limit),
    "cirrus" => tipy_cirrus_url($q, 10),
  ], $headers, 8);

  $skTitles = tipy_parse_opensearch_titles($wave1["sk"] ?? ["data" => []]);
  $enTitles = tipy_parse_opensearch_titles($wave1["en"] ?? ["data" => []]);
  // Prefer EN titles first for English celebrity names (Ben Sasse), then SK
  $resolveUrls = [];
  if ($enTitles) {
    $resolveUrls["en"] = tipy_titles_resolve_url($enTitles, "en");
  }
  if ($skTitles) {
    $resolveUrls["sk"] = tipy_titles_resolve_url($skTitles, "sk");
  }
  if ($resolveUrls) {
    $wave2 = tipy_http_get_json_multi($resolveUrls, $headers, 8);
    // EN first for name-match ranking of English queries
    if (!empty($wave2["en"])) {
      $pushIds(tipy_parse_resolved_ids($wave2["en"]));
    }
    if (!empty($wave2["sk"])) {
      $pushIds(tipy_parse_resolved_ids($wave2["sk"]));
    }
  }
  $pushIds(tipy_parse_cirrus_ids($wave1["cirrus"] ?? ["data" => []]));

  $ids = array_slice(array_keys($orderedIds), 0, 20);
  $entities = tipy_wikidata_get_entities($ids);

  // Fetch P1050 condition labels for stronger illness filter (one extra call, only if needed)
  $condIds = [];
  foreach ($entities as $ent) {
    foreach (tipy_entity_p1050_ids($ent) as $cid) {
      $condIds[$cid] = true;
    }
  }
  $condLabels = [];
  if ($condIds) {
    $condEntities = tipy_wikidata_get_entities(array_slice(array_keys($condIds), 0, 30));
    foreach ($condEntities as $cid => $cent) {
      $condLabels[$cid] = tipy_entity_display_name($cent, $cid);
    }
  }

  $out = tipy_entities_to_results($q, $ids, $entities, $takenIds, $condLabels);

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
