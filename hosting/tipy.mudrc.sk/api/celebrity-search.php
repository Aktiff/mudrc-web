<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa."], 401);
}

$q = trim((string) ($_GET["q"] ?? ""));
if (strlen($q) < 2) {
  tipy_json(["results" => [], "q" => $q]);
}

$store = tipy_load_store();
$taken = tipy_taken_wikidata_ids($store, $session["userId"]);

try {
  $results = tipy_celebrity_autocomplete($q, $taken);
  tipy_json([
    "q" => $q,
    "results" => $results,
    "note" => "Living humans only; illness filter is best-effort (Wikidata P1050 + keywords).",
  ]);
} catch (Throwable $e) {
  tipy_json(["error" => "Vyhľadávanie zlyhalo: " . $e->getMessage(), "results" => []], 502);
}
