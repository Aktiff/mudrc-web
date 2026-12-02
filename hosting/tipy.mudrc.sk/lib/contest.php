<?php
declare(strict_types=1);

function tipy_pick_count(): int {
  $cfg = tipy_load_config();
  $n = (int) ($cfg["pick_count"] ?? 3);
  return $n > 0 ? $n : 3;
}

function tipy_normalize_ids($ids): array {
  if (!is_array($ids)) {
    return [];
  }
  $out = [];
  $seen = [];
  foreach ($ids as $raw) {
    $id = trim((string) $raw);
    if ($id === "" || isset($seen[$id])) {
      continue;
    }
    $seen[$id] = true;
    $out[] = $id;
  }
  return $out;
}

/** @return array{ok:bool, ids?:array, error?:string} */
function tipy_validate_picks(array $celebrityIds, array $celebrities): array {
  $ids = tipy_normalize_ids($celebrityIds);
  $need = tipy_pick_count();
  if (count($ids) !== $need) {
    return ["ok" => false, "error" => "Vyber presne {$need} celebrity."];
  }
  $byId = [];
  foreach ($celebrities as $c) {
    if (isset($c["id"])) {
      $byId[$c["id"]] = $c;
    }
  }
  foreach ($ids as $id) {
    if (!isset($byId[$id])) {
      return ["ok" => false, "error" => "Neznáma celebrita: {$id}"];
    }
    if (empty($byId[$id]["alive"])) {
      $name = (string) ($byId[$id]["name"] ?? $id);
      return ["ok" => false, "error" => "{$name} už nie je v hre."];
    }
  }
  return ["ok" => true, "ids" => $ids];
}

function tipy_settle_if_needed(array $store): array {
  if (($store["contest"]["status"] ?? "") === "settled") {
    return $store;
  }
  $lockedIds = [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    foreach (tipy_normalize_ids($entry["celebrityIds"] ?? []) as $id) {
      $lockedIds[$id] = true;
    }
  }
  $dead = [];
  foreach ($store["celebrities"] as $c) {
    $id = (string) ($c["id"] ?? "");
    if ($id === "" || empty($lockedIds[$id])) {
      continue;
    }
    if (!empty($c["alive"]) || empty($c["deathDate"])) {
      continue;
    }
    $dead[] = $c;
  }
  usort($dead, static function ($a, $b) {
    return strcmp((string) $a["deathDate"], (string) $b["deathDate"]);
  });
  if (!$dead) {
    return $store;
  }
  $winner = $dead[0];
  $winnerId = (string) $winner["id"];
  $winnerUsers = [];
  foreach ($store["entries"] as $entry) {
    if (empty($entry["locked"])) {
      continue;
    }
    if (in_array($winnerId, tipy_normalize_ids($entry["celebrityIds"] ?? []), true)) {
      $winnerUsers[] = (string) $entry["userId"];
    }
  }
  $store["contest"]["status"] = "settled";
  $store["contest"]["winnerCelebrityId"] = $winnerId;
  $store["contest"]["winnerUserIds"] = $winnerUsers;
  $store["contest"]["settledAt"] = gmdate("c");
  return $store;
}

function tipy_apply_death(array $store, string $celebrityId, string $deathDate): array {
  foreach ($store["celebrities"] as &$c) {
    if (($c["id"] ?? "") === $celebrityId) {
      $c["alive"] = false;
      $c["deathDate"] = $deathDate;
      $c["deathConfirmedAt"] = gmdate("c");
    }
  }
  unset($c);
  return tipy_settle_if_needed($store);
}

function tipy_send_winner_mail_if_needed(array $store): array {
  if (($store["contest"]["status"] ?? "") !== "settled") {
    return ["attempted" => false, "sent" => 0];
  }
  if (!empty($store["contest"]["announcementSentAt"])) {
    return ["attempted" => false, "sent" => 0, "alreadySent" => true];
  }

  $celeb = null;
  $wid = $store["contest"]["winnerCelebrityId"] ?? null;
  foreach ($store["celebrities"] as $c) {
    if (($c["id"] ?? null) === $wid) {
      $celeb = $c;
      break;
    }
  }
  $winners = [];
  $winnerIds = $store["contest"]["winnerUserIds"] ?? [];
  foreach ($store["users"] as $u) {
    if (in_array($u["id"] ?? "", $winnerIds, true)) {
      $winners[] = $u;
    }
  }
  $names = [];
  foreach ($winners as $w) {
    $names[] = $w["name"] ?: $w["email"];
  }
  $who = $names ? implode(", ", $names) : "nikto (?)";
  $celebName = $celeb["name"] ?? "neznáma celebrita";
  $death = $celeb["deathDate"] ?? "?";

  $subject = "Tipovačka: vyhráva {$who} — {$celebName}";
  $text = "Ahoj,\n\nWikipedia/Wikidata hlási úmrtie celebrity z našej tipovačky.\n\n"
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
