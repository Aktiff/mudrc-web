<?php
declare(strict_types=1);
/**
 * HostCreators crontab (every 6h), e.g.:
 *   0 */6 * * * /usr/bin/php /home/.../tipy.mudrc.sk/cron/wikipedia.php
 * Or HTTP:
 *   wget -q -O- "https://tipy.mudrc.sk/cron/wikipedia.php?key=TIPY_CRON_SECRET"
 */
require_once dirname(__DIR__) . "/lib/bootstrap.php";

$cfg = tipy_load_config();
$secret = trim((string) ($cfg["cron_secret"] ?? ""));
$key = (string) ($_GET["key"] ?? "");
$auth = (string) ($_SERVER["HTTP_AUTHORIZATION"] ?? "");
$cli = (PHP_SAPI === "cli");

$ok = $cli;
if (!$ok && $secret !== "") {
  $ok = hash_equals($secret, $key) || $auth === "Bearer " . $secret;
}
if (!$ok && $secret === "" && tipy_allow_dev_login()) {
  $ok = true;
}
if (!$ok) {
  tipy_json(["error" => "Unauthorized"], 401);
}

$store = tipy_load_store();
$poll = tipy_poll_wikidata_deaths($store);
if (!empty($poll["error"])) {
  tipy_with_store_lock(static function (array $s) {
    $s["contest"]["lastPollAt"] = gmdate("c");
    return $s;
  });
  tipy_json(["ok" => false, "poll" => $poll], 502);
}

$next = tipy_with_store_lock(static function (array $s) use ($poll) {
  foreach ($poll["newlyDead"] as $d) {
    $s = tipy_apply_death($s, $d["celebrityId"], $d["deathDate"]);
  }
  $s["contest"]["lastPollAt"] = gmdate("c");
  return $s;
});

$mail = tipy_send_winner_mail_if_needed($next);
tipy_json(["ok" => true, "poll" => $poll, "contest" => $next["contest"], "mail" => $mail]);
