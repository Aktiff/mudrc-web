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

$store = tipy_load_store();
$poll = tipy_poll_wikidata_deaths($store);
if (!empty($poll["error"])) {
  tipy_json(["ok" => false, "poll" => $poll], 502);
}

$next = tipy_with_store_lock(static function (array $s) use ($poll) {
  foreach (array_merge($poll["newlyDead"] ?? [], $poll["refreshed"] ?? []) as $d) {
    $s = tipy_apply_death($s, (string) $d["wikidataId"], (string) $d["deathDate"]);
  }
  $s = tipy_settle_if_needed($s);
  $s["contest"]["lastPollAt"] = gmdate("c");
  return $s;
});

$mail = tipy_send_winner_mail_if_needed($next);
tipy_json([
  "ok" => true,
  "poll" => $poll,
  "contest" => $next["contest"],
  "mail" => $mail,
]);
