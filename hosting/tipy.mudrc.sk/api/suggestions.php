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

$body = tipy_read_json_body();

$normalizeScope = static function (string $raw): string {
  if ($raw === "new_contest" || $raw === "contest") {
    return "new_contest";
  }
  return "overall";
};

$validateText = static function (string $text): void {
  if ($text === "") {
    throw new RuntimeException("Napíš návrh.");
  }
  $len = function_exists("mb_strlen") ? mb_strlen($text) : strlen($text);
  if ($len > 1000) {
    throw new RuntimeException("Návrh je príliš dlhý (max 1000).");
  }
};

try {
  if ($method === "POST") {
    $text = trim((string) ($body["text"] ?? ""));
    $scope = $normalizeScope((string) ($body["scope"] ?? "overall"));
    $validateText($text);
    $saved = null;
    tipy_with_store_lock(static function (array $store) use ($session, $text, $scope, &$saved) {
      if (!isset($store["suggestions"]) || !is_array($store["suggestions"])) {
        $store["suggestions"] = [];
      }
      $saved = [
        "id" => bin2hex(random_bytes(8)),
        "userId" => $session["userId"],
        "authorName" => $session["name"] ?: "Tipér",
        "scope" => $scope,
        "contestId" => null,
        "text" => $text,
        "createdAt" => gmdate("c"),
        "updatedAt" => null,
      ];
      $store["suggestions"][] = $saved;
      if (count($store["suggestions"]) > 200) {
        $store["suggestions"] = array_slice($store["suggestions"], -200);
      }
      return $store;
    });
    tipy_json(["ok" => true, "suggestion" => $saved]);
  }

  if ($method === "PUT" || $method === "PATCH") {
    $id = trim((string) ($body["id"] ?? ""));
    $text = trim((string) ($body["text"] ?? ""));
    if ($id === "") {
      tipy_json(["error" => "Chýba id návrhu."], 400);
    }
    $validateText($text);
    $saved = null;
    tipy_with_store_lock(static function (array $store) use ($session, $id, $text, &$saved) {
      $found = false;
      foreach ($store["suggestions"] as &$s) {
        if (($s["id"] ?? "") !== $id) {
          continue;
        }
        if (($s["userId"] ?? "") !== $session["userId"]) {
          throw new RuntimeException("Môžeš upraviť len vlastný návrh.");
        }
        $s["text"] = $text;
        $s["authorName"] = $session["name"] ?: ($s["authorName"] ?? "Tipér");
        $s["updatedAt"] = gmdate("c");
        $saved = $s;
        $found = true;
        break;
      }
      unset($s);
      if (!$found) {
        throw new RuntimeException("Návrh neexistuje.");
      }
      return $store;
    });
    tipy_json(["ok" => true, "suggestion" => $saved]);
  }

  if ($method === "DELETE") {
    $id = trim((string) ($body["id"] ?? ($_GET["id"] ?? "")));
    if ($id === "") {
      tipy_json(["error" => "Chýba id návrhu."], 400);
    }
    tipy_with_store_lock(static function (array $store) use ($session, $id) {
      $next = [];
      $found = false;
      foreach ($store["suggestions"] ?? [] as $s) {
        if (($s["id"] ?? "") !== $id) {
          $next[] = $s;
          continue;
        }
        $found = true;
        if (($s["userId"] ?? "") !== $session["userId"]) {
          throw new RuntimeException("Môžeš zmazať len vlastný návrh.");
        }
      }
      if (!$found) {
        throw new RuntimeException("Návrh neexistuje.");
      }
      $store["suggestions"] = $next;
      return $store;
    });
    tipy_json(["ok" => true, "deleted" => $id]);
  }

  tipy_json(["error" => "GET, POST, PUT alebo DELETE"], 405);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
