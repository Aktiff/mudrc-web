<?php
declare(strict_types=1);

function tipy_store_path(): string {
  global $TIPY_DATA;
  return $TIPY_DATA . "/tipy-store.json";
}

function tipy_default_contest(): array {
  return [
    "id" => "contest-1",
    "title" => "Ktorá celebrita umrie prvá?",
    "prize" => "fľaša ginu",
    "status" => "open",
    /** contest-1: Wikidata P570 auto; future contests: "manual" */
    "settleMode" => "wikidata_auto",
    "pickCount" => 3,
    "odds" => [2.0, 3.5, 5.0],
    "lockStake" => 3,
    "winnerWikidataId" => null,
    "winnerName" => null,
    "winnerUserIds" => [],
    "settledAt" => null,
    "creditsSettledAt" => null,
    "announcementSentAt" => null,
    "lastPollAt" => null,
  ];
}

function tipy_empty_store(): array {
  return [
    "users" => [],
    "entries" => [],
    "deaths" => [],
    "suggestions" => [],
    "contest" => tipy_default_contest(),
  ];
}

function tipy_normalize_store(?array $data): array {
  $empty = tipy_empty_store();
  $store = is_array($data) ? $data : [];
  $contestIn = is_array($store["contest"] ?? null) ? $store["contest"] : [];
  $contest = array_merge(tipy_default_contest(), $contestIn);
  $contest["title"] = "Ktorá celebrita umrie prvá?";
  $contest["prize"] = trim((string) ($contest["prize"] ?? "")) !== ""
    ? (string) $contest["prize"]
    : "fľaša ginu";
  $contest["id"] = "contest-1";
  // Súťaž #1 always auto-settles from Wikidata deaths.
  $contest["settleMode"] = "wikidata_auto";
  $pickN = tipy_config_pick_count();
  $contest["pickCount"] = $pickN;
  $contest["odds"] = tipy_normalize_odds($contest["odds"] ?? tipy_default_odds(), $pickN);
  $lockStake = (int) ($contest["lockStake"] ?? tipy_default_lock_stake());
  $contest["lockStake"] = $lockStake > 0 ? $lockStake : tipy_default_lock_stake();
  // Only keep settled if explicit; repair runs in tipy_settle_if_needed.
  $contest["status"] = ($contest["status"] ?? "") === "settled" ? "settled" : "open";
  $contest["winnerUserIds"] = is_array($contest["winnerUserIds"] ?? null) ? $contest["winnerUserIds"] : [];
  // Clear bogus winner fields when open.
  if ($contest["status"] !== "settled") {
    $contest["winnerWikidataId"] = $contest["winnerWikidataId"] ?? null;
    $contest["winnerName"] = $contest["winnerName"] ?? null;
    $contest["settledAt"] = null;
    $contest["creditsSettledAt"] = null;
  }

  // Migrate legacy celebrityIds entries → picks[{wikidataId}]
  $entries = [];
  foreach (is_array($store["entries"] ?? null) ? $store["entries"] : [] as $e) {
    if (!is_array($e)) {
      continue;
    }
    if (!isset($e["picks"]) && isset($e["celebrityIds"]) && is_array($e["celebrityIds"])) {
      $e["picks"] = [];
      foreach ($e["celebrityIds"] as $cid) {
        $e["picks"][] = ["wikidataId" => (string) $cid, "name" => (string) $cid, "age" => null, "birthDate" => null];
      }
    }
    $e["contestId"] = $e["contestId"] ?? "contest-1";
    $e["picks"] = is_array($e["picks"] ?? null) ? $e["picks"] : [];
    $entries[] = $e;
  }

  $deaths = is_array($store["deaths"] ?? null) ? $store["deaths"] : [];
  $suggestions = [];
  foreach (is_array($store["suggestions"] ?? null) ? $store["suggestions"] : [] as $s) {
    if (!is_array($s) || trim((string) ($s["text"] ?? "")) === "") {
      continue;
    }
    $suggestions[] = [
      "id" => (string) ($s["id"] ?? bin2hex(random_bytes(8))),
      "userId" => (string) ($s["userId"] ?? ""),
      "authorName" => (string) ($s["authorName"] ?? "Tipér"),
      "scope" => in_array(($s["scope"] ?? ""), ["new_contest", "contest"], true)
        ? "new_contest"
        : "overall",
      "contestId" => null,
      "text" => (string) $s["text"],
      "createdAt" => (string) ($s["createdAt"] ?? gmdate("c")),
    ];
  }

  $normalized = [
    "users" => is_array($store["users"] ?? null) ? $store["users"] : [],
    "entries" => $entries,
    "deaths" => $deaths,
    "suggestions" => $suggestions,
    "contest" => $contest,
  ];
  $normalized = tipy_migrate_user_credits($normalized);
  return tipy_settle_if_needed($normalized);
}

function tipy_load_store(): array {
  $path = tipy_store_path();
  if (!is_file($path)) {
    return tipy_normalize_store(null);
  }
  $raw = json_decode((string) file_get_contents($path), true);
  $rawArr = is_array($raw) ? $raw : null;
  $store = tipy_normalize_store($rawArr);
  // Persist reopen if disk still said settled without a real locked death.
  $rawStatus = is_array($rawArr["contest"] ?? null) ? ($rawArr["contest"]["status"] ?? null) : null;
  $newStatus = $store["contest"]["status"] ?? null;
  $persist = ($rawStatus === "settled" && $newStatus === "open");
  // Migrate credits / suggestions / odds into live store without FTP overwrite.
  if (is_array($rawArr)) {
    if (!isset($rawArr["suggestions"])) {
      $persist = true;
    }
    if (!isset($rawArr["contest"]["odds"]) || !isset($rawArr["contest"]["lockStake"])) {
      $persist = true;
    }
    foreach ($rawArr["users"] ?? [] as $ru) {
      if (is_array($ru) && !array_key_exists("credits", $ru)) {
        $persist = true;
        break;
      }
    }
  }
  if ($persist) {
    tipy_save_store($store);
  }
  return $store;
}

function tipy_save_store(array $store): void {
  $path = tipy_store_path();
  $dir = dirname($path);
  if (!is_dir($dir)) {
    mkdir($dir, 0750, true);
  }
  $tmp = $path . ".tmp." . getmypid();
  $json = json_encode($store, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  if ($json === false) {
    throw new RuntimeException("JSON encode failed");
  }
  if (file_put_contents($tmp, $json . "\n", LOCK_EX) === false) {
    throw new RuntimeException("Write tmp store failed");
  }
  if (!rename($tmp, $path)) {
    @unlink($tmp);
    throw new RuntimeException("Rename store failed");
  }
}

function tipy_with_store_lock(callable $mutator): array {
  $lockPath = tipy_store_path() . ".lock";
  $fh = fopen($lockPath, "c+");
  if ($fh === false) {
    throw new RuntimeException("Cannot open store lock");
  }
  try {
    if (!flock($fh, LOCK_EX)) {
      throw new RuntimeException("Cannot lock store");
    }
    $store = tipy_load_store();
    $next = $mutator($store);
    if (!is_array($next)) {
      throw new RuntimeException("Store mutator must return array");
    }
    tipy_save_store($next);
    return $next;
  } finally {
    flock($fh, LOCK_UN);
    fclose($fh);
  }
}
