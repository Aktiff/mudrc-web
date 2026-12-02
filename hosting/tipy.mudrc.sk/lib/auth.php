<?php
declare(strict_types=1);

const TIPY_SESSION_COOKIE = "tipy_session";
/**
 * Persistent login: Chromium caps cookies at ~400 days — use that max.
 * tipy_current_session() slide-refreshes so active browsers stay signed in.
 */
const TIPY_SESSION_MAX_AGE = 60 * 60 * 24 * 400;

function tipy_session_secret(): string {
  $cfg = tipy_load_config();
  $s = trim((string) ($cfg["session_secret"] ?? ""));
  return $s !== "" ? $s : "tipy-dev-session-secret-change-me";
}

function tipy_public_base(): string {
  $cfg = tipy_load_config();
  $base = rtrim((string) ($cfg["public_base"] ?? "https://tipy.mudrc.sk"), "/");
  return $base !== "" ? $base : "https://tipy.mudrc.sk";
}

/** Dev-only tools (simulate death). */
function tipy_allow_dev_tools(): bool {
  $cfg = tipy_load_config();
  return !empty($cfg["allow_dev_tools"]) || !empty($cfg["allow_dev_login"]);
}

function tipy_normalize_name(string $name): string {
  $name = trim(preg_replace('/\s+/u', " ", $name) ?? $name);
  if (function_exists("mb_strtolower")) {
    return mb_strtolower($name, "UTF-8");
  }
  if (function_exists("transliterator_transliterate")) {
    $lower = transliterator_transliterate("Any-Lower", $name);
    if (is_string($lower) && $lower !== "") {
      return $lower;
    }
  }
  return strtolower($name);
}

function tipy_valid_email(string $email): bool {
  return (bool) filter_var($email, FILTER_VALIDATE_EMAIL);
}

function tipy_hash_password(string $password): string {
  $hash = password_hash($password, PASSWORD_DEFAULT);
  if ($hash === false) {
    throw new RuntimeException("Nepodarilo sa zahashovať heslo.");
  }
  return $hash;
}

function tipy_verify_password(string $password, string $hash): bool {
  if ($hash === "") {
    return false;
  }
  return password_verify($password, $hash);
}

/** Public user payload — never include passwordHash. */
function tipy_public_user(array $user): array {
  return [
    "id" => (string) ($user["id"] ?? ""),
    "name" => (string) ($user["name"] ?? ""),
    "nameKey" => (string) ($user["nameKey"] ?? ""),
    "email" => (string) ($user["email"] ?? ""),
    "createdAt" => (string) ($user["createdAt"] ?? ""),
  ];
}

function tipy_set_cookie(string $name, string $value, int $maxAge): void {
  $secure = (!empty($_SERVER["HTTPS"]) && $_SERVER["HTTPS"] !== "off")
    || (($_SERVER["SERVER_PORT"] ?? null) == 443)
    || (($_SERVER["HTTP_X_FORWARDED_PROTO"] ?? "") === "https");
  // Deletion: expire in the past.
  if ($maxAge < 0) {
    $expires = time() - 3600;
    $maxAgeHeader = 0;
    $value = "";
  } else {
    $expires = time() + $maxAge;
    $maxAgeHeader = $maxAge;
  }
  // Explicit Max-Age + Expires (far-future / browser-max practical lifetime).
  $cookie = sprintf(
    "%s=%s; Expires=%s; Max-Age=%d; Path=/; HttpOnly; SameSite=Lax%s",
    $name,
    $value,
    gmdate("D, d M Y H:i:s", $expires) . " GMT",
    $maxAgeHeader,
    $secure ? "; Secure" : ""
  );
  header("Set-Cookie: " . $cookie, false);
}

function tipy_clear_cookie(string $name): void {
  tipy_set_cookie($name, "", -3600);
}

function tipy_create_session_token(array $user, int $maxAge = TIPY_SESSION_MAX_AGE): string {
  $payload = [
    "userId" => $user["userId"],
    "email" => $user["email"],
    "name" => $user["name"],
    "exp" => time() + $maxAge,
  ];
  $payloadB64 = tipy_b64url_encode(json_encode($payload, JSON_UNESCAPED_UNICODE));
  $sig = tipy_b64url_encode(hash_hmac("sha256", $payloadB64, tipy_session_secret(), true));
  return $payloadB64 . "." . $sig;
}

function tipy_verify_session_token(?string $token): ?array {
  if (!$token || strpos($token, ".") === false) {
    return null;
  }
  [$payloadB64, $sig] = explode(".", $token, 2);
  $expected = tipy_b64url_encode(hash_hmac("sha256", $payloadB64, tipy_session_secret(), true));
  if (!hash_equals($expected, $sig)) {
    return null;
  }
  $json = tipy_b64url_decode($payloadB64);
  $payload = json_decode($json, true);
  if (!is_array($payload) || empty($payload["userId"]) || empty($payload["name"]) || empty($payload["exp"])) {
    return null;
  }
  if ((int) $payload["exp"] < time()) {
    return null;
  }
  return [
    "userId" => (string) $payload["userId"],
    "email" => (string) ($payload["email"] ?? ""),
    "name" => (string) $payload["name"],
  ];
}

function tipy_current_session(): ?array {
  $session = tipy_verify_session_token($_COOKIE[TIPY_SESSION_COOKIE] ?? null);
  if ($session) {
    // Sliding expiry: renew cookie + token on every authenticated request.
    tipy_issue_session_for_user([
      "id" => $session["userId"],
      "email" => $session["email"],
      "name" => $session["name"],
    ]);
  }
  return $session;
}

function tipy_issue_session_for_user(array $user): void {
  $token = tipy_create_session_token([
    "userId" => $user["id"],
    "email" => $user["email"],
    "name" => $user["name"],
  ]);
  tipy_set_cookie(TIPY_SESSION_COOKIE, $token, TIPY_SESSION_MAX_AGE);
}

/**
 * Register: unique by email. Creates account and caller issues session.
 *
 * @return array{user:array, created:bool}
 */
function tipy_register_user(string $name, string $email, string $password): array {
  $name = trim(preg_replace('/\s+/u', " ", $name) ?? $name);
  $email = strtolower(trim($email));
  $password = (string) $password;

  if ($name === "") {
    throw new RuntimeException("Zadaj meno / prezývku.");
  }
  if (!tipy_valid_email($email)) {
    throw new RuntimeException("Zadaj platný e-mail.");
  }
  if (strlen($password) < 1) {
    throw new RuntimeException("Zadaj heslo.");
  }

  $nameKey = tipy_normalize_name($name);
  $passwordHash = tipy_hash_password($password);
  $saved = null;
  $created = false;

  tipy_with_store_lock(static function (array $store) use ($name, $nameKey, $email, $password, $passwordHash, &$saved, &$created) {
    foreach ($store["users"] as $u) {
      if (strtolower((string) ($u["email"] ?? "")) !== $email) {
        continue;
      }
      // Existing account: login with provided password (do not claim "created").
      if (empty($u["passwordHash"]) || !tipy_verify_password($password, (string) $u["passwordHash"])) {
        throw new RuntimeException("Tento e-mail už má účet — prihlás sa (nesprávne heslo).");
      }
      $saved = $u;
      $created = false;
      return $store;
    }
    $saved = [
      "id" => bin2hex(random_bytes(16)),
      "name" => $name,
      "nameKey" => $nameKey,
      "email" => $email,
      "passwordHash" => $passwordHash,
      "createdAt" => gmdate("c"),
    ];
    $store["users"][] = $saved;
    $created = true;
    return $store;
  });

  return [
    "user" => tipy_public_user($saved),
    "created" => $created,
  ];
}

/**
 * Login by email + password.
 */
function tipy_login_user(string $email, string $password): array {
  $email = strtolower(trim($email));
  if (!tipy_valid_email($email)) {
    throw new RuntimeException("Zadaj platný e-mail.");
  }
  if ($password === "") {
    throw new RuntimeException("Zadaj heslo.");
  }

  $store = tipy_load_store();
  $found = null;
  foreach ($store["users"] as $u) {
    if (strtolower((string) ($u["email"] ?? "")) === $email) {
      $found = $u;
      break;
    }
  }
  if (!$found || empty($found["passwordHash"])) {
    throw new RuntimeException("Nesprávny e-mail alebo heslo.");
  }
  if (!tipy_verify_password($password, (string) $found["passwordHash"])) {
    throw new RuntimeException("Nesprávny e-mail alebo heslo.");
  }
  return tipy_public_user($found);
}

function tipy_update_nickname(string $userId, string $name): array {
  $name = trim(preg_replace('/\s+/u', " ", $name) ?? $name);
  if ($name === "") {
    throw new RuntimeException("Zadaj prezývku.");
  }
  $nameKey = tipy_normalize_name($name);
  $saved = null;
  tipy_with_store_lock(static function (array $store) use ($userId, $name, $nameKey, &$saved) {
    $found = false;
    foreach ($store["users"] as &$u) {
      if (($u["id"] ?? "") === $userId) {
        $u["name"] = $name;
        $u["nameKey"] = $nameKey;
        $saved = $u;
        $found = true;
        break;
      }
    }
    unset($u);
    if (!$found) {
      throw new RuntimeException("Používateľ neexistuje.");
    }
    return $store;
  });
  tipy_issue_session_for_user($saved);
  return tipy_public_user($saved);
}

function tipy_auth_diagnostics(): array {
  $cfg = tipy_load_config();
  $secret = trim((string) ($cfg["session_secret"] ?? ""));
  return [
    "mode" => "register+login",
    "allowDevTools" => tipy_allow_dev_tools(),
    "sessionSecretSet" => $secret !== "" && $secret !== "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  ];
}
