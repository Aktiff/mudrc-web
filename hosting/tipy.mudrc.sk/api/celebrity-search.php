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
  $t0 = microtime(true);
  $results = tipy_celebrity_autocomplete($q, $taken);
  $ms = (int) round((microtime(true) - $t0) * 1000);
  tipy_json([
    "q" => $q,
    "results" => $results,
    "ms" => $ms,
    "note" => "Name-match rank; SK popisy; rakovina cez P1050+Wikipedia extract; P570 live; FTD/afázia OK.",
  ]);
} catch (Throwable $e) {
  tipy_json(["error" => "Vyhľadávanie zlyhalo: " . $e->getMessage(), "results" => []], 502);
}
