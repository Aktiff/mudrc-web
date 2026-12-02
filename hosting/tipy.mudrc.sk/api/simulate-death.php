<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}

$cfg = tipy_load_config();
$secret = trim((string) ($cfg["cron_secret"] ?? ""));
$auth = (string) ($_SERVER["HTTP_AUTHORIZATION"] ?? "");
$bearerOk = $secret !== "" && $auth === "Bearer " . $secret;

if (!tipy_allow_dev_tools() && !$bearerOk) {
  tipy_json(["error" => "Dev simulate vypnuté."], 403);
}

$body = tipy_read_json_body();
$wikidataId = trim((string) ($body["wikidataId"] ?? $body["celebrityId"] ?? ""));
if ($wikidataId === "") {
  tipy_json(["error" => "wikidataId required"], 400);
}
$deathDate = trim((string) ($body["deathDate"] ?? gmdate("Y-m-d")));

$store = tipy_with_store_lock(static function (array $s) use ($wikidataId, $deathDate) {
  return tipy_apply_death($s, $wikidataId, $deathDate);
});
$mail = tipy_send_winner_mail_if_needed($store);
$fresh = tipy_load_store();
tipy_json(["ok" => true, "contest" => $fresh["contest"], "mail" => $mail]);
