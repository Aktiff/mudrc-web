<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

$session = tipy_current_session();
$store = tipy_load_store();
$usersById = [];
foreach ($store["users"] as $u) {
  $usersById[$u["id"]] = $u;
}

$meEntry = null;
if ($session) {
  foreach ($store["entries"] as $e) {
    if (($e["userId"] ?? "") === $session["userId"]) {
      $meEntry = $e;
      break;
    }
  }
}

$board = [];
foreach ($store["entries"] as $entry) {
  $user = $usersById[$entry["userId"]] ?? null;
  $locked = !empty($entry["locked"]);
  $board[] = [
    "userId" => $entry["userId"],
    "name" => $user["name"] ?? "Tipér",
    "email" => $user["email"] ?? null,
    "picture" => $user["picture"] ?? null,
    "locked" => $locked,
    "lockedAt" => $entry["lockedAt"] ?? null,
    "celebrityIds" => $locked ? tipy_normalize_ids($entry["celebrityIds"] ?? []) : [],
    "pickCount" => count(tipy_normalize_ids($entry["celebrityIds"] ?? [])),
  ];
}

$celebs = [];
foreach ($store["celebrities"] as $c) {
  $celebs[] = [
    "id" => $c["id"],
    "name" => $c["name"],
    "note" => $c["note"] ?? null,
    "imageUrl" => $c["imageUrl"] ?? null,
    "alive" => !empty($c["alive"]),
    "deathDate" => $c["deathDate"] ?? null,
    "hasWikidata" => !empty($c["wikidataId"]),
  ];
}

tipy_json([
  "pickCount" => tipy_pick_count(),
  "contest" => $store["contest"],
  "celebrities" => $celebs,
  "me" => $session
    ? array_merge($session, ["entry" => $meEntry])
    : null,
  "board" => $board,
  "auth" => tipy_auth_diagnostics(),
  "smtp" => tipy_smtp_diagnostics(),
  "hosting" => "hostcreators",
]);
