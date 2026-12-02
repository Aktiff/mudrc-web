<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "PUT" && ($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "PUT or POST"], 405);
}

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa cez Google."], 401);
}

$body = tipy_read_json_body();
$ids = $body["celebrityIds"] ?? [];

try {
  $saved = null;
  tipy_with_store_lock(static function (array $store) use ($session, $ids, &$saved) {
    if (($store["contest"]["status"] ?? "") === "settled") {
      throw new RuntimeException("Súťaž je už uzavretá.");
    }
    foreach ($store["entries"] as $e) {
      if (($e["userId"] ?? "") === $session["userId"] && !empty($e["locked"])) {
        throw new RuntimeException("Tipy sú zamknuté — už ich nemôžeš meniť.");
      }
    }
    $validated = tipy_validate_picks(is_array($ids) ? $ids : [], $store["celebrities"]);
    if (!$validated["ok"]) {
      throw new RuntimeException($validated["error"]);
    }
    $entry = [
      "userId" => $session["userId"],
      "celebrityIds" => $validated["ids"],
      "locked" => false,
      "lockedAt" => null,
      "updatedAt" => gmdate("c"),
    ];
    $found = false;
    foreach ($store["entries"] as &$e) {
      if (($e["userId"] ?? "") === $session["userId"]) {
        $e = $entry;
        $found = true;
        break;
      }
    }
    unset($e);
    if (!$found) {
      $store["entries"][] = $entry;
    }
    $saved = $entry;
    return $store;
  });
  tipy_json(["ok" => true, "entry" => $saved]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
