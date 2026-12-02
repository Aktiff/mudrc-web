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

$body = tipy_read_json_body();
$incomingPicks = isset($body["picks"]) && is_array($body["picks"]) ? $body["picks"] : null;

try {
  $saved = null;
  $occupied = [];
  tipy_with_store_lock(static function (array $store) use ($session, $incomingPicks, &$saved, &$occupied) {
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
    $row = $idx !== null ? $store["entries"][$idx] : [
      "userId" => $session["userId"],
      "contestId" => "contest-1",
      "picks" => [],
      "locked" => false,
      "lockedAt" => null,
    ];
    if (!empty($row["locked"])) {
      $saved = $row;
      return $store;
    }
    $picksSource = $incomingPicks !== null ? $incomingPicks : ($row["picks"] ?? []);
    $validated = tipy_validate_picks_for_lock($picksSource, $store, $session["userId"]);
    if (!$validated["ok"]) {
      $occupied = $validated["occupied"] ?? [];
      throw new RuntimeException($validated["error"] ?? "Tipy sa nedajú zamknúť.");
    }

    $stake = (int) ($store["contest"]["lockStake"] ?? tipy_default_lock_stake());
    if ($stake < 1) {
      $stake = tipy_default_lock_stake();
    }
    $uIdx = tipy_find_user_index($store, $session["userId"]);
    if ($uIdx === null) {
      throw new RuntimeException("Používateľ neexistuje.");
    }
    $credits = tipy_user_credits($store["users"][$uIdx]);
    if ($credits < $stake) {
      throw new RuntimeException("Málo kreditov (potrebuješ {$stake}, máš {$credits}).");
    }
    $store["users"][$uIdx]["credits"] = $credits - $stake;

    $odds = tipy_normalize_odds($store["contest"]["odds"] ?? tipy_default_odds(), tipy_pick_count());
    $picks = $validated["picks"];
    foreach ($picks as $i => &$p) {
      $p["odds"] = $odds[$i] ?? 2.0;
    }
    unset($p);

    $entry = $row;
    $entry["contestId"] = "contest-1";
    $entry["picks"] = $picks;
    $entry["odds"] = $odds;
    $entry["stake"] = $stake;
    $entry["locked"] = true;
    $entry["lockedAt"] = gmdate("c");
    $entry["updatedAt"] = gmdate("c");
    if ($idx === null) {
      $store["entries"][] = $entry;
    } else {
      $store["entries"][$idx] = $entry;
    }
    $saved = $entry;
    return $store;
  });
  tipy_json(["ok" => true, "entry" => $saved]);
} catch (Throwable $e) {
  $payload = ["error" => $e->getMessage()];
  if (!empty($occupied)) {
    $payload["occupied"] = $occupied;
    $payload["error"] = "už obsadené";
  }
  tipy_json($payload, 400);
}
