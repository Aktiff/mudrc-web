<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa."], 401);
}

$method = $_SERVER["REQUEST_METHOD"] ?? "GET";

if ($method === "GET") {
  $store = tipy_load_store();
  tipy_json(["ok" => true, "suggestions" => $store["suggestions"] ?? []]);
}

if ($method !== "POST") {
  tipy_json(["error" => "POST or GET"], 405);
}

$body = tipy_read_json_body();
$text = trim((string) ($body["text"] ?? ""));
// overall = tipovačka improvements; new_contest = ideas for future contests
$rawScope = (string) ($body["scope"] ?? "overall");
if ($rawScope === "new_contest" || $rawScope === "contest") {
  $scope = "new_contest";
} else {
  $scope = "overall";
}
$contestId = null;

if ($text === "") {
  tipy_json(["error" => "Napíš návrh."], 400);
}
if (function_exists("mb_strlen") ? mb_strlen($text) > 1000 : strlen($text) > 1000) {
  tipy_json(["error" => "Návrh je príliš dlhý (max 1000)."], 400);
}

$saved = null;
try {
  tipy_with_store_lock(static function (array $store) use ($session, $text, $scope, $contestId, &$saved) {
    if (!isset($store["suggestions"]) || !is_array($store["suggestions"])) {
      $store["suggestions"] = [];
    }
    $saved = [
      "id" => bin2hex(random_bytes(8)),
      "userId" => $session["userId"],
      "authorName" => $session["name"] ?: "Tipér",
      "scope" => $scope,
      "contestId" => $contestId,
      "text" => $text,
      "createdAt" => gmdate("c"),
    ];
    $store["suggestions"][] = $saved;
    // Cap history
    if (count($store["suggestions"]) > 200) {
      $store["suggestions"] = array_slice($store["suggestions"], -200);
    }
    return $store;
  });
  tipy_json(["ok" => true, "suggestion" => $saved]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
