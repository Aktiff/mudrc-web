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
$meUser = null;
if ($session) {
  $meUser = $usersById[$session["userId"]] ?? null;
  foreach ($store["entries"] as $e) {
    if (($e["userId"] ?? "") === $session["userId"]) {
      $meEntry = [
        "userId" => $e["userId"],
        "contestId" => $e["contestId"] ?? "contest-1",
        "picks" => tipy_normalize_picks($e["picks"] ?? []),
        "odds" => tipy_normalize_odds($e["odds"] ?? ($store["contest"]["odds"] ?? []), tipy_pick_count()),
        "stake" => isset($e["stake"]) ? (int) $e["stake"] : null,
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
$isAdmin = tipy_is_admin($session);

$board = [];
foreach ($store["entries"] as $entry) {
  $user = $usersById[$entry["userId"]] ?? null;
  $locked = !empty($entry["locked"]);
  $picks = tipy_normalize_picks($entry["picks"] ?? []);
  $isMe = $session && ($entry["userId"] ?? "") === $session["userId"];
  $showNames = $isMe || ($locked && $revealOthers);
  $visiblePicks = $showNames
    ? array_map(static function ($p) use ($store) {
      $death = $store["deaths"][$p["wikidataId"]] ?? ($p["deathDate"] ?? null);
      $row = [
        "wikidataId" => $p["wikidataId"],
        "name" => $p["name"],
        "age" => $p["age"],
        "birthDate" => $p["birthDate"],
        "deathDate" => $death,
        "alive" => empty($death),
      ];
      if (isset($p["odds"])) {
        $row["odds"] = $p["odds"];
      }
      return $row;
    }, $picks)
    : [];

  $board[] = [
    "userId" => $entry["userId"],
    "name" => $user["name"] ?? "Tipér",
    "locked" => $locked,
    "lockedAt" => $entry["lockedAt"] ?? null,
    "pickCount" => ($isMe || $revealOthers) ? count($picks) : ($locked ? tipy_pick_count() : 0),
    "picks" => $visiblePicks,
  ];
}

$contest = $store["contest"];
$odds = tipy_normalize_odds($contest["odds"] ?? tipy_default_odds(), tipy_pick_count());
$contestOut = [
  "id" => $contest["id"] ?? "contest-1",
  "title" => $contest["title"] ?? "Ktorá celebrita umrie prvá?",
  "prize" => $contest["prize"] ?? "fľaša ginu",
  "status" => $contest["status"] ?? "open",
  "settleMode" => tipy_contest_settle_mode($contest),
  "pickCount" => tipy_pick_count(),
  "odds" => $odds,
  "lockStake" => (int) ($contest["lockStake"] ?? tipy_default_lock_stake()),
  "winnerWikidataId" => $contest["winnerWikidataId"] ?? null,
  "winnerName" => $contest["winnerName"] ?? null,
  "winnerUserIds" => $contest["winnerUserIds"] ?? [],
  "settledAt" => $contest["settledAt"] ?? null,
  "settledVia" => $contest["settledVia"] ?? null,
  "lastPollAt" => $contest["lastPollAt"] ?? null,
];

$lockedPickOptions = [];
if ($isAdmin) {
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
      $lockedPickOptions[$p["wikidataId"]] = [
        "wikidataId" => $p["wikidataId"],
        "name" => $p["name"],
      ];
    }
  }
  $lockedPickOptions = array_values($lockedPickOptions);
}

$meOut = null;
if ($session) {
  $meOut = array_merge($session, [
    "entry" => $meEntry,
    "credits" => $meUser ? tipy_user_credits($meUser) : tipy_default_credits(),
    "isAdmin" => $isAdmin,
  ]);
}

$adminUsers = [];
if ($isAdmin) {
  foreach ($store["users"] as $u) {
    $adminUsers[] = [
      "id" => $u["id"],
      "name" => $u["name"] ?? "",
      "email" => $u["email"] ?? "",
      "credits" => tipy_user_credits($u),
    ];
  }
}

$suggestions = [];
if ($session) {
  $suggestions = $store["suggestions"] ?? [];
}

tipy_json([
  "pickCount" => tipy_pick_count(),
  "contest" => $contestOut,
  "me" => $meOut,
  "board" => $board,
  "suggestions" => $suggestions,
  "adminUsers" => $adminUsers,
  "lockedPickOptions" => $lockedPickOptions,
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
