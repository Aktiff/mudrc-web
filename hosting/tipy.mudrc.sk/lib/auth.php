<?php
declare(strict_types=1);

const TIPY_SESSION_COOKIE = "tipy_session";
/** Cookie lifetime: 1 year — stay logged in among friends. */
const TIPY_SESSION_MAX_AGE = 60 * 60 * 24 * 365;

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

/** Dev-only tools (simulate death). Login itself is always open. */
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
  // Last resort: ASCII-ish fold (hosting should have mbstring).
  return strtolower($name);
}

function tipy_valid_email(string $email): bool {
  return (bool) filter_var($email, FILTER_VALIDATE_EMAIL);
}

function tipy_set_cookie(string $name, string $value, int $maxAge): void {
  $secure = (!empty($_SERVER["HTTPS"]) && $_SERVER["HTTPS"] !== "off")
    || (($_SERVER["SERVER_PORT"] ?? null) == 443)
    || (($_SERVER["HTTP_X_FORWARDED_PROTO"] ?? "") === "https");
  $opts = [
    "expires" => time() + $maxAge,
    "path" => "/",
    "secure" => $secure,
    "httponly" => true,
    "samesite" => "Lax",
  ];
  setcookie($name, $value, $opts);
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
  return tipy_verify_session_token($_COOKIE[TIPY_SESSION_COOKIE] ?? null);
}

/**
 * Upsert by display name (primary identity). Email is stored but not verified.
 */
function tipy_upsert_user_by_name(string $name, string $email): array {
  $name = trim(preg_replace('/\s+/u', " ", $name) ?? $name);
  $email = strtolower(trim($email));
  $nameKey = tipy_normalize_name($name);
  if ($name === "" || $nameKey === "") {
    throw new RuntimeException("Zadaj meno.");
  }
  if (!tipy_valid_email($email)) {
    throw new RuntimeException("Zadaj platný e-mail.");
  }

  $saved = null;
  tipy_with_store_lock(static function (array $store) use ($name, $email, $nameKey, &$saved) {
    foreach ($store["users"] as &$u) {
      $existingKey = (string) ($u["nameKey"] ?? tipy_normalize_name((string) ($u["name"] ?? "")));
      if ($existingKey === $nameKey) {
        $u["name"] = $name;
        $u["nameKey"] = $nameKey;
        $u["email"] = $email;
        $saved = $u;
        return $store;
      }
    }
    unset($u);
    $saved = [
      "id" => bin2hex(random_bytes(16)),
      "name" => $name,
      "nameKey" => $nameKey,
      "email" => $email,
      "createdAt" => gmdate("c"),
    ];
    $store["users"][] = $saved;
    return $store;
  });
  return $saved;
}

function tipy_auth_diagnostics(): array {
  $cfg = tipy_load_config();
  $secret = trim((string) ($cfg["session_secret"] ?? ""));
  return [
    "mode" => "name+email",
    "allowDevTools" => tipy_allow_dev_tools(),
    "sessionSecretSet" => $secret !== "" && $secret !== "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  ];
}
