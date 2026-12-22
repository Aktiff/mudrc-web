<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}

$session = tipy_current_session();
if (!$session) {
  tipy_json(["error" => "Prihlás sa."], 401);
}
if (!tipy_is_admin($session)) {
  tipy_json(["error" => "Len admin."], 403);
}

$body = tipy_read_json_body();
$n = tipy_pick_count();

try {
  $contest = null;
  tipy_with_store_lock(static function (array $store) use ($body, $n, &$contest) {
    if (isset($body["odds"])) {
      $store["contest"]["odds"] = tipy_normalize_odds($body["odds"], $n);
    }
    if (array_key_exists("lockStake", $body)) {
      $stake = (int) $body["lockStake"];
      if ($stake < 1 || $stake > 100) {
        throw new RuntimeException("lockStake musí byť 1–100.");
      }
      $store["contest"]["lockStake"] = $stake;
    }
    $contest = $store["contest"];
    return $store;
  });
  tipy_json([
    "ok" => true,
    "odds" => tipy_normalize_odds($contest["odds"] ?? [], $n),
    "lockStake" => (int) ($contest["lockStake"] ?? tipy_default_lock_stake()),
  ]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
