<?php
declare(strict_types=1);

const TIPY_DEFAULT_CREDITS = 10;

function tipy_admin_emails(): array {
  $cfg = tipy_load_config();
  $raw = $cfg["admin_emails"] ?? [];
  if (!is_array($raw)) {
    $raw = [];
  }
  $out = [];
  foreach ($raw as $email) {
    $e = strtolower(trim((string) $email));
    if ($e !== "" && tipy_valid_email($e)) {
      $out[$e] = true;
    }
  }
  return array_keys($out);
}

function tipy_is_admin(?array $session): bool {
  if (!$session) {
    return false;
  }
  $email = strtolower(trim((string) ($session["email"] ?? "")));
  if ($email === "") {
    return false;
  }
  return in_array($email, tipy_admin_emails(), true);
}

function tipy_default_credits(): int {
  $cfg = tipy_load_config();
  $n = (int) ($cfg["starting_credits"] ?? TIPY_DEFAULT_CREDITS);
  return $n >= 0 ? $n : TIPY_DEFAULT_CREDITS;
}

function tipy_config_pick_count(): int {
  $cfg = tipy_load_config();
  $n = (int) ($cfg["pick_count"] ?? 3);
  return $n > 0 ? $n : 3;
}

function tipy_default_odds(): array {
  $cfg = tipy_load_config();
  $raw = $cfg["default_odds"] ?? [2.0, 3.5, 5.0];
  return tipy_normalize_odds($raw, tipy_config_pick_count());
}

function tipy_default_lock_stake(): int {
  $cfg = tipy_load_config();
  $n = (int) ($cfg["lock_stake"] ?? tipy_config_pick_count());
  return $n > 0 ? $n : tipy_config_pick_count();
}

/** @return list<float> */
function tipy_normalize_odds($raw, int $count): array {
  $out = [];
  if (!is_array($raw)) {
    $raw = [];
  }
  for ($i = 0; $i < $count; $i++) {
    $v = isset($raw[$i]) ? (float) $raw[$i] : 2.0;
    if ($v < 1.01) {
      $v = 1.01;
    }
    if ($v > 100) {
      $v = 100.0;
    }
    $out[] = round($v, 2);
  }
  return $out;
}

function tipy_user_credits(array $user): int {
  if (!array_key_exists("credits", $user)) {
    return tipy_default_credits();
  }
  return (int) $user["credits"];
}

/**
 * Ensure every user has credits (migrate live store without overwrite).
 * Missing key → starting_credits (default 10). Explicit 0 stays 0.
 */
function tipy_migrate_user_credits(array $store): array {
  $start = tipy_default_credits();
  foreach ($store["users"] as &$u) {
    if (!is_array($u)) {
      continue;
    }
    if (!array_key_exists("credits", $u)) {
      $u["credits"] = $start;
    } else {
      $u["credits"] = (int) $u["credits"];
    }
  }
  unset($u);
  return $store;
}

function tipy_find_user_index(array $store, string $userId): ?int {
  foreach ($store["users"] as $i => $u) {
    if (($u["id"] ?? "") === $userId) {
      return (int) $i;
    }
  }
  return null;
}

function tipy_adjust_credits(array $store, string $userId, int $delta): array {
  $idx = tipy_find_user_index($store, $userId);
  if ($idx === null) {
    throw new RuntimeException("Používateľ neexistuje.");
  }
  $cur = tipy_user_credits($store["users"][$idx]);
  $next = $cur + $delta;
  if ($next < 0) {
    throw new RuntimeException("Kredity nemôžu ísť pod 0.");
  }
  $store["users"][$idx]["credits"] = $next;
  return $store;
}
