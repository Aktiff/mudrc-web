<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa cez Google."], 401);
}

try {
  $saved = null;
  tipy_with_store_lock(static function (array $store) use ($session, &$saved) {
    if (($store["contest"]["status"] ?? "") === "settled") {
      throw new RuntimeException("Súťaž je už uzavretá.");
    }
    $idx = null;
    foreach ($store["entries"] as $i => $e) {
      if (($e["userId"] ?? "") === $session["userId"]) {
        $idx = $i;
        break;
      }
    }
    if ($idx === null) {
      throw new RuntimeException("Najprv ulož 3 tipy.");
    }
    $row = $store["entries"][$idx];
    if (!empty($row["locked"])) {
      $saved = $row;
      return $store;
    }
    $validated = tipy_validate_picks($row["celebrityIds"] ?? [], $store["celebrities"]);
    if (!$validated["ok"]) {
      throw new RuntimeException($validated["error"]);
    }
    $entry = $row;
    $entry["celebrityIds"] = $validated["ids"];
    $entry["locked"] = true;
    $entry["lockedAt"] = gmdate("c");
    $entry["updatedAt"] = gmdate("c");
    $store["entries"][$idx] = $entry;
    $saved = $entry;
    return $store;
  });
  tipy_json(["ok" => true, "entry" => $saved]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
