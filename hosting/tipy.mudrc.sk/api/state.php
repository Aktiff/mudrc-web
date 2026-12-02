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
      $meEntry = [
        "userId" => $e["userId"],
        "contestId" => $e["contestId"] ?? "contest-1",
        "picks" => tipy_normalize_picks($e["picks"] ?? []),
        "locked" => !empty($e["locked"]),
        "lockedAt" => $e["lockedAt"] ?? null,
        "updatedAt" => $e["updatedAt"] ?? null,
      ];
      break;
    }
  }
}

$taken = tipy_taken_wikidata_ids($store, $session["userId"] ?? null);

// Others' celebrity names only after *current user* locks (or contest settled).
$meLocked = $meEntry && !empty($meEntry["locked"]);
$contestSettled = (($store["contest"]["status"] ?? "") === "settled");
$revealOthers = $meLocked || $contestSettled;

$board = [];
foreach ($store["entries"] as $entry) {
  $user = $usersById[$entry["userId"]] ?? null;
  $locked = !empty($entry["locked"]);
  $picks = tipy_normalize_picks($entry["picks"] ?? []);
  $isMe = $session && ($entry["userId"] ?? "") === $session["userId"];
  // Own picks always; others' names only after my lock (or settled).
  $showNames = $isMe || ($locked && $revealOthers);
  $visiblePicks = $showNames
    ? array_map(static function ($p) use ($store) {
      $death = $store["deaths"][$p["wikidataId"]] ?? ($p["deathDate"] ?? null);
      return [
        "wikidataId" => $p["wikidataId"],
        "name" => $p["name"],
        "age" => $p["age"],
        "birthDate" => $p["birthDate"],
        "deathDate" => $death,
        "alive" => empty($death),
      ];
    }, $picks)
    : [];

  $board[] = [
    "userId" => $entry["userId"],
    "name" => $user["name"] ?? "Tipér",
    "locked" => $locked,
    "lockedAt" => $entry["lockedAt"] ?? null,
    // Don't leak how many tips others have until names may be revealed.
    "pickCount" => ($isMe || $revealOthers) ? count($picks) : ($locked ? tipy_pick_count() : 0),
    "picks" => $visiblePicks,
  ];
}

$contest = $store["contest"];
$contestOut = [
  "id" => $contest["id"] ?? "contest-1",
  "title" => $contest["title"] ?? "Ktorá celebrita umrie prvá?",
  "prize" => $contest["prize"] ?? "fľaša ginu",
  "status" => $contest["status"] ?? "open",
  "pickCount" => tipy_pick_count(),
  "winnerWikidataId" => $contest["winnerWikidataId"] ?? null,
  "winnerName" => $contest["winnerName"] ?? null,
  "winnerUserIds" => $contest["winnerUserIds"] ?? [],
  "settledAt" => $contest["settledAt"] ?? null,
  "lastPollAt" => $contest["lastPollAt"] ?? null,
];

tipy_json([
  "pickCount" => tipy_pick_count(),
  "contest" => $contestOut,
  "me" => $session
    ? array_merge($session, ["entry" => $meEntry])
    : null,
  "board" => $board,
  "takenWikidataIds" => array_keys($taken),
  "auth" => tipy_auth_diagnostics(),
  "smtp" => tipy_smtp_diagnostics(),
  "hosting" => "hostcreators",
  "filters" => [
    "livingOnly" => true,
    "illnessFilter" => "best-effort",
    "illnessNote" => "Wikidata P1050 + keyword heuristics; incomplete coverage — many public figures lack medical claims.",
  ],
]);
