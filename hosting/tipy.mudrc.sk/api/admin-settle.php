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
$wid = trim((string) ($body["winnerWikidataId"] ?? ""));
if ($wid === "") {
  tipy_json(["error" => "Chýba winnerWikidataId (zamknutý tip)."], 400);
}

try {
  $contest = null;
  tipy_with_store_lock(static function (array $store) use ($wid, &$contest) {
    $store = tipy_manual_settle($store, $wid);
    $contest = $store["contest"];
    return $store;
  });
  $fresh = tipy_load_store();
  $mail = tipy_send_winner_mail_if_needed($fresh);
  tipy_json([
    "ok" => true,
    "contest" => $fresh["contest"],
    "mail" => $mail,
    "note" => tipy_contest_settle_mode($fresh["contest"]) === "wikidata_auto"
      ? "Súťaž #1 je auto Wikidata; manuálny settle bol force."
      : "Manuálne uzavreté.",
  ]);
} catch (Throwable $e) {
  tipy_json(["error" => $e->getMessage()], 400);
}
