<?php
declare(strict_types=1);

function tipy_celebrities_path(): string {
  global $TIPY_DATA;
  return $TIPY_DATA . "/celebrities.json";
}

function tipy_store_path(): string {
  global $TIPY_DATA;
  return $TIPY_DATA . "/tipy-store.json";
}

function tipy_empty_store(): array {
  return [
    "celebrities" => [],
    "users" => [],
    "entries" => [],
    "contest" => [
      "status" => "open",
      "winnerCelebrityId" => null,
      "winnerUserIds" => [],
      "settledAt" => null,
      "announcementSentAt" => null,
      "lastPollAt" => null,
    ],
  ];
}

function tipy_read_celebrities_seed(): array {
  $path = tipy_celebrities_path();
  if (!is_file($path)) {
    return [];
  }
  $raw = json_decode((string) file_get_contents($path), true);
  return is_array($raw) ? $raw : [];
}

function tipy_normalize_store(?array $data): array {
  $empty = tipy_empty_store();
  $store = is_array($data) ? $data : [];
  $celebs = $store["celebrities"] ?? [];
  if (!is_array($celebs) || count($celebs) === 0) {
    $celebs = tipy_read_celebrities_seed();
  }
  $contest = is_array($store["contest"] ?? null) ? $store["contest"] : $empty["contest"];
  return tipy_settle_if_needed([
    "celebrities" => $celebs,
    "users" => is_array($store["users"] ?? null) ? $store["users"] : [],
    "entries" => is_array($store["entries"] ?? null) ? $store["entries"] : [],
    "contest" => [
      "status" => ($contest["status"] ?? "") === "settled" ? "settled" : "open",
      "winnerCelebrityId" => $contest["winnerCelebrityId"] ?? null,
      "winnerUserIds" => is_array($contest["winnerUserIds"] ?? null) ? $contest["winnerUserIds"] : [],
      "settledAt" => $contest["settledAt"] ?? null,
      "announcementSentAt" => $contest["announcementSentAt"] ?? null,
      "lastPollAt" => $contest["lastPollAt"] ?? null,
    ],
  ]);
}

function tipy_load_store(): array {
  $path = tipy_store_path();
  if (!is_file($path)) {
    return tipy_normalize_store(null);
  }
  $raw = json_decode((string) file_get_contents($path), true);
  return tipy_normalize_store(is_array($raw) ? $raw : null);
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
