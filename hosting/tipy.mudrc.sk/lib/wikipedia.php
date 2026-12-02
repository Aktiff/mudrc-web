<?php
declare(strict_types=1);

/**
 * Wikidata / Wikipedia helpers: celebrity autocomplete + death poll.
 *
 * - Rank by name-match (exact/full first).
 * - Labels: mul|sk|en (Wikidata mul migration — e.g. Bruce Willis).
 * - Cancer filter: P1050 cancer IDs + Wikipedia intro extract keywords
 *   (catches Ben Sasse). Does NOT exclude FTD/aphasia (Bruce Willis stays).
 * - Death: always honor live P570; cache hits re-check death and drop dead.
 * - Speed: parallel waves + short cache; no extra P1050 label fan-out.
 */

const TIPY_WIKI_UA = "mudrc-tipy/0.4 (https://tipy.mudrc.sk; tipy@mudrc.sk)";
const TIPY_SEARCH_CACHE_TTL = 900; // 15 min — deaths / diagnoses change
const TIPY_SEARCH_CACHE_VER = "ac6";
const TIPY_AC_RESULT_LIMIT = 14;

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
  return sprintf("%s-%s-%s", ltrim($m[1], "+"), $m[2], $m[3]);
}

function tipy_age_from_birth(?string $iso): ?int {
  if (!$iso || !preg_match('/^\d{4}-\d{2}-\d{2}$/', $iso)) {
    return null;
  }
  try {
    return (int) (new DateTimeImmutable($iso))->diff(new DateTimeImmutable("now"))->y;
  } catch (Throwable $e) {
    return null;
  }
}

function tipy_str_lower(string $s): string {
  return function_exists("mb_strtolower") ? mb_strtolower($s, "UTF-8") : strtolower($s);
}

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
 * Lower = better. Prefer exact full name, then exact surname token,
 * then other token matches; fame (wiki order) is a separate tie-break.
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
  $qTokens = preg_split('/\s+/', $qn, -1, PREG_SPLIT_NO_EMPTY) ?: [];
  $nTokens = preg_split('/\s+/', $nn, -1, PREG_SPLIT_NO_EMPTY) ?: [];
  if (!$qTokens || !$nTokens) {
    return 50.0;
  }

  // Multi-word query: ordered token prefixes (e.g. "bruce willis")
  if (count($qTokens) > 1 && count($qTokens) <= count($nTokens)) {
    $ordered = true;
    for ($i = 0; $i < count($qTokens); $i++) {
      if (strpos($nTokens[$i], $qTokens[$i]) !== 0) {
        $ordered = false;
        break;
      }
    }
    if ($ordered) {
      return count($qTokens) === count($nTokens) ? 0.5 : 1.0;
    }
  }

  // Single-token (or last query token): exact surname (last name token) wins
  $qKey = $qTokens[count($qTokens) - 1];
  $last = $nTokens[count($nTokens) - 1];
  // Strip trailing feminine -ová for SK surnames when comparing
  $lastBare = preg_replace('/ova$/u', "", $last) ?? $last;
  if ($last === $qKey || $lastBare === $qKey) {
    return 1.5; // e.g. "willis" → Bruce Willis, "hoffman" → Dustin Hoffman
  }
  // Exact match on any given-name / middle token (Willis McGahee)
  foreach ($nTokens as $i => $nt) {
    if ($i === count($nTokens) - 1) {
      continue;
    }
    if ($nt === $qKey) {
      return 3.0;
    }
  }
  if (strpos($nn, $qn) === 0) {
    return 3.5;
  }
  // Prefix on surname
  if (strpos($last, $qKey) === 0 || strpos($lastBare, $qKey) === 0) {
    return 4.0;
  }
  foreach ($nTokens as $nt) {
    if (strpos($nt, $qKey) === 0) {
      return 5.0;
    }
  }
  if (strpos($nn, $qn) !== false) {
    return 6.0;
  }
  return 40.0;
}

/** Cancer / neoplasm / terminal-cancer Wikidata IDs only (not FTD/aphasia). */
function tipy_blocked_cancer_ids(): array {
  return [
    "Q12078" => true, // cancer
    "Q189588" => true, // lung
    "Q128581" => true, // breast
    "Q181257" => true, // prostate
    "Q212961" => true, // colorectal
    "Q208414" => true, // pancreatic
    "Q172341" => true, // ovarian
    "Q207847" => true, // liver
    "Q938205" => true, // stomach
    "Q324334" => true, // esophageal
    "Q324695" => true, // bladder
    "Q180228" => true, // kidney
    "Q18123741" => true, // brain
    "Q29496" => true, // leukemia
    "Q190805" => true, // lymphoma
    "Q208569" => true, // NHL
    "Q264118" => true, // Hodgkin
    "Q180614" => true, // myeloma
    "Q188874" => true, // melanoma
    "Q1134484" => true, // terminal illness
    "Q9303627" => true, // neoplasm
  ];
}

function tipy_cancer_keywords(): array {
  return [
    "pancreatic cancer", "lung cancer", "breast cancer", "prostate cancer",
    "stage-4 cancer", "stage 4 cancer", "stage four cancer", "terminal cancer",
    "metastatic cancer", "diagnosed with cancer", "cancer diagnosis",
    "carcinoma", "leukemia", "leukaemia", "lymphoma", "melanoma", "myeloma",
    "chemotherapy", "oncolog",
    "rakovina", "nádor", "nador", "leukémia", "leukemia", "lymfóm", "lymfom",
    "melanóm", "melanom", "onkol", "chemoterapi", "termináln", "metastáz",
    // bare "cancer" last — still match
    "cancer",
  ];
}

function tipy_text_looks_cancer(string $text): bool {
  $t = tipy_str_lower($text);
  // Avoid matching "cancer" inside unrelated tokens if needed; cancer is specific enough
  foreach (tipy_cancer_keywords() as $kw) {
    if ($kw !== "" && strpos($t, $kw) !== false) {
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

/** Cancer via P1050 cancer IDs or bio/wiki text — NOT FTD/aphasia. */
function tipy_entity_has_cancer_signal(array $entity, string $extraText = ""): bool {
  $blocked = tipy_blocked_cancer_ids();
  foreach (tipy_entity_p1050_ids($entity) as $id) {
    if (isset($blocked[$id])) {
      return true;
    }
  }
  $blob = $extraText . " "
    . (string) ($entity["descriptions"]["en"]["value"] ?? "") . " "
    . (string) ($entity["descriptions"]["sk"]["value"] ?? "");
  return tipy_text_looks_cancer($blob);
}

function tipy_entity_display_name(array $entity, string $fallback = ""): string {
  return (string) (
    $entity["labels"]["sk"]["value"]
    ?? $entity["labels"]["en"]["value"]
    ?? $entity["labels"]["mul"]["value"]
    ?? $fallback
  );
}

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
  if (function_exists("mb_strtoupper") && function_exists("mb_substr")) {
    return mb_strtoupper(mb_substr($out, 0, 1, "UTF-8"), "UTF-8") . mb_substr($out, 1, null, "UTF-8");
  }
  return ucfirst($out);
}

function tipy_search_cache_dir(): string {
  global $TIPY_DATA;
  return $TIPY_DATA . "/cache";
}

function tipy_search_cache_key(string $q): string {
  return TIPY_SEARCH_CACHE_VER . "-" . md5(tipy_str_lower(trim($q)));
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

function tipy_search_cache_delete(string $q): void {
  $path = tipy_search_cache_dir() . "/" . tipy_search_cache_key($q) . ".json";
  if (is_file($path)) {
    @unlink($path);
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
      "languages" => "mul|sk|en",
      "format" => "json",
    ]);
    $res = tipy_http_get_json($url, tipy_wiki_headers(), 8);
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

/** Intro extracts for cancer keyword scan. */
function tipy_extracts_url(array $titles, string $lang): string {
  $host = $lang === "sk" ? "sk.wikipedia.org" : "en.wikipedia.org";
  return "https://{$host}/w/api.php?" . http_build_query([
    "action" => "query",
    "prop" => "extracts|pageprops",
    "ppprop" => "wikibase_item",
    "exintro" => "1",
    "explaintext" => "1",
    "redirects" => "1",
    "titles" => implode("|", array_slice($titles, 0, 12)),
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

/** @return array{ids:list<string>, titleToId:array<string,string>} */
function tipy_parse_resolved(array $res): array {
  $pages = $res["data"]["query"]["pages"] ?? [];
  $ids = [];
  $titleToId = [];
  if (is_array($pages)) {
    foreach ($pages as $page) {
      $wid = $page["pageprops"]["wikibase_item"] ?? null;
      $title = (string) ($page["title"] ?? "");
      if (is_string($wid) && $wid !== "") {
        $ids[] = $wid;
        if ($title !== "") {
          $titleToId[$title] = $wid;
        }
      }
    }
  }
  return ["ids" => $ids, "titleToId" => $titleToId];
}

/** @return array{cancerIds:array<string,true>, idExtract:array<string,string>} */
function tipy_parse_extracts_cancer(array $res): array {
  $pages = $res["data"]["query"]["pages"] ?? [];
  $cancerIds = [];
  $idExtract = [];
  if (!is_array($pages)) {
    return ["cancerIds" => [], "idExtract" => []];
  }
  foreach ($pages as $page) {
    $wid = $page["pageprops"]["wikibase_item"] ?? null;
    $extract = (string) ($page["extract"] ?? "");
    if (!is_string($wid) || $wid === "") {
      continue;
    }
    $idExtract[$wid] = $extract;
    if ($extract !== "" && tipy_text_looks_cancer($extract)) {
      $cancerIds[$wid] = true;
    }
  }
  return ["cancerIds" => $cancerIds, "idExtract" => $idExtract];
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

function tipy_entities_to_results(
  string $q,
  array $ids,
  array $entities,
  array $takenIds,
  array $cancerByWiki = []
): array {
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
    $name = tipy_entity_display_name($ent, $id);
    if ($name === "" || $name === $id) {
      continue;
    }
    $descSk = (string) ($ent["descriptions"]["sk"]["value"] ?? "");
    $descEn = (string) ($ent["descriptions"]["en"]["value"] ?? "");
    $wikiText = (string) ($cancerByWiki["_extract"][$id] ?? "");
    if (!empty($cancerByWiki[$id]) || tipy_entity_has_cancer_signal($ent, $wikiText . " " . $descEn . " " . $descSk)) {
      continue;
    }
    $birth = tipy_entity_birth_iso($ent);
    $age = tipy_age_from_birth($birth);
    $nameEn = (string) ($ent["labels"]["en"]["value"] ?? $ent["labels"]["mul"]["value"] ?? "");
    $nameSk = (string) ($ent["labels"]["sk"]["value"] ?? "");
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
      "description" => tipy_description_to_sk($descSk !== "" ? $descSk : null, $descEn !== "" ? $descEn : null),
      "occupied" => !empty($takenIds[$id]),
      "_match" => $match,
      "_hasAge" => $age !== null,
      "_wiki" => (int) ($wikiRank[$id] ?? 999),
    ];
  }

  usort($candidates, static function ($a, $b) {
    // 1) name-match, 2) fame (wiki/opensearch order), 3) known age
    if ($a["_match"] !== $b["_match"]) {
      return $a["_match"] < $b["_match"] ? -1 : 1;
    }
    if ($a["_wiki"] !== $b["_wiki"]) {
      return $a["_wiki"] <=> $b["_wiki"];
    }
    if ($a["_hasAge"] !== $b["_hasAge"]) {
      return $a["_hasAge"] ? -1 : 1;
    }
    return strcmp($a["name"], $b["name"]);
  });

  // Drop weak mismatches when we already have solid name hits
  $strong = 0;
  foreach ($candidates as $c) {
    if ($c["_match"] <= 5.0) {
      $strong++;
    }
  }
  $out = [];
  foreach ($candidates as $c) {
    if ($strong >= 4 && $c["_match"] >= 20.0) {
      continue;
    }
    unset($c["_match"], $c["_hasAge"], $c["_wiki"]);
    $out[] = $c;
    if (count($out) >= TIPY_AC_RESULT_LIMIT) {
      break;
    }
  }
  return $out;
}

/**
 * Re-check P570 on cached rows; drop dead; refresh age/name; invalidate if changed.
 */
function tipy_refresh_cached_results(string $q, array $cached, array $takenIds): array {
  $ids = [];
  foreach ($cached as $row) {
    if (!empty($row["wikidataId"])) {
      $ids[] = (string) $row["wikidataId"];
    }
  }
  $entities = tipy_wikidata_get_entities($ids);
  $fresh = [];
  $changed = false;
  foreach ($cached as $row) {
    $id = (string) ($row["wikidataId"] ?? "");
    $ent = $entities[$id] ?? null;
    if (!$ent || !empty($ent["missing"]) || tipy_entity_has_death($ent) || !tipy_entity_is_human($ent)) {
      $changed = true;
      continue;
    }
    $name = tipy_entity_display_name($ent, (string) ($row["name"] ?? $id));
    $birth = tipy_entity_birth_iso($ent);
    $age = tipy_age_from_birth($birth);
    $descSk = (string) ($ent["descriptions"]["sk"]["value"] ?? "");
    $descEn = (string) ($ent["descriptions"]["en"]["value"] ?? "");
    if (tipy_entity_has_cancer_signal($ent, $descEn . " " . $descSk)) {
      $changed = true;
      continue;
    }
    $next = [
      "wikidataId" => $id,
      "name" => $name,
      "age" => $age,
      "birthDate" => $birth,
      "description" => tipy_description_to_sk($descSk !== "" ? $descSk : null, $descEn !== "" ? $descEn : null),
      "occupied" => !empty($takenIds[$id]),
    ];
    if (($row["name"] ?? null) !== $next["name"] || ($row["age"] ?? null) !== $next["age"]) {
      $changed = true;
    }
    $fresh[] = $next;
  }
  if ($changed) {
    if (!$fresh) {
      tipy_search_cache_delete($q);
    } else {
      $toCache = [];
      foreach ($fresh as $row) {
        $c = $row;
        $c["occupied"] = false;
        $toCache[] = $c;
      }
      tipy_search_cache_set($q, $toCache);
    }
  } else {
    foreach ($fresh as &$row) {
      $row["occupied"] = !empty($takenIds[$row["wikidataId"] ?? ""]);
    }
    unset($row);
  }
  return $fresh;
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
    // Always re-validate P570 / cancer P1050 so Michael Caine etc. drop quickly
    return tipy_refresh_cached_results($q, $cached, $takenIds);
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

  $limit = 12;

  // Wave 1: OpenSearch sk+en + cirrus in parallel
  $wave1 = tipy_http_get_json_multi([
    "sk" => tipy_opensearch_url($q, "sk", $limit),
    "en" => tipy_opensearch_url($q, "en", $limit),
    "cirrus" => tipy_cirrus_url($q, 10),
  ], $headers, 7);

  $skTitles = tipy_parse_opensearch_titles($wave1["sk"] ?? ["data" => []]);
  $enTitles = tipy_parse_opensearch_titles($wave1["en"] ?? ["data" => []]);

  // Wave 2: resolve + EN extracts. Wikipedia order first = fame proxy (Bruce Willis, Dustin Hoffman).
  $wave2urls = [];
  if ($enTitles) {
    $wave2urls["enResolve"] = tipy_titles_resolve_url($enTitles, "en");
    $wave2urls["enExtract"] = tipy_extracts_url($enTitles, "en");
  }
  if ($skTitles) {
    $wave2urls["skResolve"] = tipy_titles_resolve_url($skTitles, "sk");
  }
  $cancerByWiki = [];
  $extractById = [];
  $fameRank = []; // wikidataId => opensearch position (lower = more famous)
  if ($wave2urls) {
    $wave2 = tipy_http_get_json_multi($wave2urls, $headers, 7);
    if (!empty($wave2["enResolve"])) {
      $enParsed = tipy_parse_resolved($wave2["enResolve"]);
      // Preserve EN OpenSearch title order for fame
      $pos = 0;
      foreach ($enTitles as $title) {
        $wid = $enParsed["titleToId"][$title] ?? null;
        if ($wid && !isset($fameRank[$wid])) {
          $fameRank[$wid] = $pos;
        }
        $pos++;
      }
      $pushIds($enParsed["ids"]);
    }
    if (!empty($wave2["skResolve"])) {
      $pushIds(tipy_parse_resolved($wave2["skResolve"])["ids"]);
    }
    if (!empty($wave2["enExtract"])) {
      $parsed = tipy_parse_extracts_cancer($wave2["enExtract"]);
      $cancerByWiki = $parsed["cancerIds"];
      $extractById = $parsed["idExtract"];
    }
  }
  // Cirrus last (fill-in only — must not steal fame order from Wikipedia)
  $pushIds(tipy_parse_cirrus_ids($wave1["cirrus"] ?? ["data" => []]));
  $cancerByWiki["_extract"] = $extractById;

  $ids = array_slice(array_keys($orderedIds), 0, 24);
  // Overlay fame ranks onto insertion order for sorting
  if ($fameRank) {
    $reordered = [];
    asort($fameRank, SORT_NUMERIC);
    foreach (array_keys($fameRank) as $wid) {
      if (isset($orderedIds[$wid])) {
        $reordered[$wid] = true;
      }
    }
    foreach ($ids as $wid) {
      if (!isset($reordered[$wid])) {
        $reordered[$wid] = true;
      }
    }
    $ids = array_slice(array_keys($reordered), 0, 24);
  }
  // Wave 3: one entity fetch (mul labels + P570)
  $entities = tipy_wikidata_get_entities($ids);
  $out = tipy_entities_to_results($q, $ids, $entities, $takenIds, $cancerByWiki);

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

/**
 * Poll Wikidata P570 for all locked tip IDs (súťaž #1 auto-settle).
 * Re-fetches every run; returns newlyDead + refreshed (date changed).
 *
 * @return array{checked:int, newlyDead:array, refreshed:array, error?:string}
 */
function tipy_poll_wikidata_deaths(array $store): array {
  $ids = tipy_locked_wikidata_ids($store);
  try {
    $deaths = tipy_fetch_death_dates($ids);
    $newly = [];
    $refreshed = [];
    $nameById = [];
    foreach ($store["entries"] as $entry) {
      if (empty($entry["locked"])) {
        continue;
      }
      foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
        $nameById[$p["wikidataId"]] = $p["name"];
      }
    }
    foreach ($deaths as $wid => $deathDate) {
      $prev = $store["deaths"][$wid] ?? null;
      if ($prev === null || $prev === "") {
        $newly[] = [
          "wikidataId" => $wid,
          "name" => $nameById[$wid] ?? $wid,
          "deathDate" => $deathDate,
        ];
      } elseif ((string) $prev !== (string) $deathDate) {
        $refreshed[] = [
          "wikidataId" => $wid,
          "name" => $nameById[$wid] ?? $wid,
          "deathDate" => $deathDate,
          "previous" => (string) $prev,
        ];
      }
    }
    // Invalidate autocomplete caches when deaths appear/change
    if ($newly || $refreshed) {
      $dir = tipy_search_cache_dir();
      foreach (glob($dir . "/" . TIPY_SEARCH_CACHE_VER . "-*.json") ?: [] as $f) {
        @unlink($f);
      }
    }
    return [
      "checked" => count($ids),
      "newlyDead" => $newly,
      "refreshed" => $refreshed,
      "aliveStill" => max(0, count($ids) - count($deaths)),
    ];
  } catch (Throwable $e) {
    return ["checked" => count($ids), "newlyDead" => [], "refreshed" => [], "error" => $e->getMessage()];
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
