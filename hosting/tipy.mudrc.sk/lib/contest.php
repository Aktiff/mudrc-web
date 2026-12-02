<?php
declare(strict_types=1);

function tipy_pick_count(): int {
  $cfg = tipy_load_config();
  $n = (int) ($cfg["pick_count"] ?? 3);
  return $n > 0 ? $n : 3;
}

/** @return list<array{wikidataId:string,name:string,age:?int,birthDate:?string}> */
function tipy_normalize_picks($picks): array {
  if (!is_array($picks)) {
    return [];
  }
  $out = [];
  $seen = [];
  foreach ($picks as $raw) {
    if (!is_array($raw)) {
      continue;
    }
    $wid = trim((string) ($raw["wikidataId"] ?? ""));
    $name = trim((string) ($raw["name"] ?? ""));
    if ($wid === "" || $name === "" || isset($seen[$wid])) {
      continue;
    }
    $seen[$wid] = true;
    $age = $raw["age"] ?? null;
    $row = [
      "wikidataId" => $wid,
      "name" => $name,
      "age" => is_numeric($age) ? (int) $age : null,
      "birthDate" => isset($raw["birthDate"]) ? (string) $raw["birthDate"] : null,
    ];
    if (isset($raw["odds"]) && is_numeric($raw["odds"])) {
      $row["odds"] = round((float) $raw["odds"], 2);
    }
    $out[] = $row;
  }
  return $out;
}

/** Wikidata IDs already locked by someone else. */
function tipy_taken_wikidata_ids(array $store, ?string $exceptUserId = null): array {
  $taken = [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    if ($exceptUserId !== null && ($entry["userId"] ?? "") === $exceptUserId) {
      continue;
    }
    foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
      $taken[$p["wikidataId"]] = true;
    }
  }
  return $taken;
}

/**
 * @return array{ok:bool, picks?:array, error?:string, occupied?:list<string>}
 */
function tipy_validate_picks_for_lock(array $picks, array $store, string $userId): array {
  $normalized = tipy_normalize_picks($picks);
  $need = tipy_pick_count();
  if (count($normalized) !== $need) {
    return ["ok" => false, "error" => "Vyber presne {$need} celebrity."];
  }
  $taken = tipy_taken_wikidata_ids($store, $userId);
  $occupied = [];
  foreach ($normalized as $p) {
    if (!empty($taken[$p["wikidataId"]])) {
      $occupied[] = $p["wikidataId"];
    }
  }
  if ($occupied) {
    return [
      "ok" => false,
      "error" => "Niektoré celebrity sú už obsadené.",
      "occupied" => $occupied,
    ];
  }
  return ["ok" => true, "picks" => $normalized];
}

/** Locked picks that have a real death date (pick or deaths map). */
function tipy_locked_dead_picks(array $store): array {
  $dead = [];
  $deaths = is_array($store["deaths"] ?? null) ? $store["deaths"] : [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
      $death = $p["deathDate"] ?? null;
      if (!$death && !empty($deaths[$p["wikidataId"]])) {
        $death = $deaths[$p["wikidataId"]];
      }
      if (!$death) {
        continue;
      }
      $dead[] = [
        "wikidataId" => $p["wikidataId"],
        "name" => $p["name"],
        "deathDate" => (string) $death,
      ];
    }
  }
  return $dead;
}

/** Reopen contest-1 if marked settled without any confirmed locked death. */
function tipy_repair_contest_status(array $store): array {
  $status = (string) ($store["contest"]["status"] ?? "open");
  $dead = tipy_locked_dead_picks($store);
  if ($status === "settled" && !$dead) {
    $store["contest"]["status"] = "open";
    $store["contest"]["winnerWikidataId"] = null;
    $store["contest"]["winnerName"] = null;
    $store["contest"]["winnerUserIds"] = [];
    $store["contest"]["settledAt"] = null;
    // Keep announcementSentAt as historical flag if present.
  }
  if ($status !== "settled" && $status !== "open") {
    $store["contest"]["status"] = $dead ? "settled" : "open";
  }
  return $store;
}

function tipy_settle_if_needed(array $store): array {
  $store = tipy_repair_contest_status($store);
  if (($store["contest"]["status"] ?? "") === "settled") {
    return $store;
  }

  $dead = tipy_locked_dead_picks($store);
  if (!$dead) {
    return $store;
  }

  usort($dead, static function ($a, $b) {
    return strcmp((string) $a["deathDate"], (string) $b["deathDate"]);
  });
  $winner = $dead[0];
  $wid = $winner["wikidataId"];
  $winnerUsers = [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    foreach (tipy_normalize_picks($entry["picks"] ?? []) as $p) {
      if ($p["wikidataId"] === $wid) {
        $winnerUsers[] = (string) $entry["userId"];
        break;
      }
    }
  }

  $store["contest"]["status"] = "settled";
  $store["contest"]["winnerWikidataId"] = $wid;
  $store["contest"]["winnerName"] = $winner["name"];
  $store["contest"]["winnerUserIds"] = $winnerUsers;
  $store["contest"]["settledAt"] = gmdate("c");
  return tipy_pay_winner_credits($store, $wid);
}

/**
 * Pay winners stake×kurz for the winning tip slot (once per settle).
 */
function tipy_pay_winner_credits(array $store, string $winnerWikidataId): array {
  if (!empty($store["contest"]["creditsSettledAt"])) {
    return $store;
  }
  $paid = false;
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    $picks = tipy_normalize_picks($entry["picks"] ?? []);
    $slot = null;
    foreach ($picks as $i => $p) {
      if ($p["wikidataId"] === $winnerWikidataId) {
        $slot = $i;
        break;
      }
    }
    if ($slot === null) {
      continue;
    }
    $oddsList = tipy_normalize_odds(
      $entry["odds"] ?? ($store["contest"]["odds"] ?? tipy_default_odds()),
      count($picks) ?: tipy_pick_count()
    );
    $stakeTotal = (int) ($entry["stake"] ?? ($store["contest"]["lockStake"] ?? tipy_default_lock_stake()));
    $n = max(1, count($picks));
    $stakePer = $stakeTotal / $n;
    $odd = $oddsList[$slot] ?? 2.0;
    $payout = (int) max(0, round($stakePer * $odd));
    if ($payout <= 0) {
      continue;
    }
    $uid = (string) ($entry["userId"] ?? "");
    $idx = tipy_find_user_index($store, $uid);
    if ($idx === null) {
      continue;
    }
    $store["users"][$idx]["credits"] = tipy_user_credits($store["users"][$idx]) + $payout;
    $paid = true;
  }
  if ($paid || !empty($store["contest"]["winnerUserIds"])) {
    $store["contest"]["creditsSettledAt"] = gmdate("c");
  }
  return $store;
}

function tipy_apply_death(array $store, string $wikidataId, string $deathDate): array {
  if (!isset($store["deaths"]) || !is_array($store["deaths"])) {
    $store["deaths"] = [];
  }
  $store["deaths"][$wikidataId] = $deathDate;
  foreach ($store["entries"] as &$entry) {
    foreach ($entry["picks"] as &$p) {
      if (($p["wikidataId"] ?? "") === $wikidataId) {
        $p["deathDate"] = $deathDate;
        $p["alive"] = false;
      }
    }
    unset($p);
  }
  unset($entry);
  return tipy_settle_if_needed($store);
}

function tipy_send_winner_mail_if_needed(array $store): array {
  if (($store["contest"]["status"] ?? "") !== "settled") {
    return ["attempted" => false, "sent" => 0];
  }
  if (!empty($store["contest"]["announcementSentAt"])) {
    return ["attempted" => false, "sent" => 0, "alreadySent" => true];
  }

  $celebName = (string) ($store["contest"]["winnerName"] ?? "neznáma celebrita");
  $death = $store["deaths"][$store["contest"]["winnerWikidataId"] ?? ""] ?? "?";
  $winners = [];
  foreach ($store["users"] as $u) {
    if (in_array($u["id"] ?? "", $store["contest"]["winnerUserIds"] ?? [], true)) {
      $winners[] = $u;
    }
  }
  $names = [];
  foreach ($winners as $w) {
    $names[] = $w["name"] ?: $w["email"];
  }
  $who = $names ? implode(", ", $names) : "nikto (?)";

  $subject = "Tipovačka: vyhráva {$who} — {$celebName}";
  $text = "Ahoj,\n\nWikidata hlási úmrtie celebrity z tipovačky „Ktorá celebrita umrie prvá?“.\n\n"
    . "Celebrita: {$celebName}\nDátum: {$death}\nVyhráva fľašu ginu: {$who}\n\n— tipy.mudrc.sk\n";
  $html = "<p>Prvá zo zamknutých tipov: <strong>" . htmlspecialchars($celebName, ENT_QUOTES, "UTF-8")
    . "</strong> ({$death}).</p><p><strong>Vyhráva: "
    . htmlspecialchars($who, ENT_QUOTES, "UTF-8") . "</strong></p>";

  if (!tipy_smtp_configured()) {
    return ["attempted" => true, "sent" => 0, "skipped" => true, "error" => "SMTP nie je nakonfigurované"];
  }

  $sent = 0;
  $errors = [];
  foreach ($store["users"] as $u) {
    $to = trim((string) ($u["email"] ?? ""));
    if ($to === "") {
      continue;
    }
    $res = tipy_smtp_send($to, $subject, $text, $html);
    if (!empty($res["ok"])) {
      $sent++;
    } elseif (!empty($res["error"])) {
      $errors[] = $to . ": " . $res["error"];
    }
  }

  if ($sent > 0) {
    tipy_with_store_lock(static function (array $s) {
      $s["contest"]["announcementSentAt"] = gmdate("c");
      return $s;
    });
  }

  return [
    "attempted" => true,
    "sent" => $sent,
    "error" => $errors ? implode("; ", array_slice($errors, 0, 3)) : null,
  ];
}
