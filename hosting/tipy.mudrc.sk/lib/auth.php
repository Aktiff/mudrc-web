<?php
declare(strict_types=1);

const TIPY_SESSION_COOKIE = "tipy_session";
const TIPY_OAUTH_STATE_COOKIE = "tipy_oauth_state";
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

function tipy_google_configured(): bool {
  $cfg = tipy_load_config();
  return trim((string) ($cfg["google_client_id"] ?? "")) !== ""
    && trim((string) ($cfg["google_client_secret"] ?? "")) !== "";
}

/** Dev-only tools (simulate death) and optional local login. */
function tipy_allow_dev_tools(): bool {
  $cfg = tipy_load_config();
  return !empty($cfg["allow_dev_tools"]) || !empty($cfg["allow_dev_login"]);
}

function tipy_allow_dev_login(): bool {
  $cfg = tipy_load_config();
  return !empty($cfg["allow_dev_login"]);
}

function tipy_oauth_redirect_uri(): string {
  return tipy_public_base() . "/api/auth-callback.php";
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

/** Public user payload — never include secrets. */
function tipy_public_user(array $user): array {
  return [
    "id" => (string) ($user["id"] ?? ""),
    "googleId" => (string) ($user["googleId"] ?? ""),
    "name" => (string) ($user["name"] ?? ""),
    "nameKey" => (string) ($user["nameKey"] ?? ""),
    "email" => (string) ($user["email"] ?? ""),
    "picture" => $user["picture"] ?? null,
    "credits" => tipy_user_credits($user),
    "createdAt" => (string) ($user["createdAt"] ?? ""),
  ];
}

function tipy_set_cookie(string $name, string $value, int $maxAge): void {
  $secure = (!empty($_SERVER["HTTPS"]) && $_SERVER["HTTPS"] !== "off")
    || (($_SERVER["SERVER_PORT"] ?? null) == 443)
    || (($_SERVER["HTTP_X_FORWARDED_PROTO"] ?? "") === "https");
  if ($maxAge < 0) {
    $expires = time() - 3600;
    $maxAgeHeader = 0;
    $value = "";
  } else {
    $expires = time() + $maxAge;
    $maxAgeHeader = $maxAge;
  }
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
    "googleId" => $user["googleId"] ?? "",
    "email" => $user["email"],
    "name" => $user["name"],
    "picture" => $user["picture"] ?? null,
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
  if (!is_array($payload) || empty($payload["userId"]) || empty($payload["email"]) || empty($payload["exp"])) {
    return null;
  }
  // Google (or explicit dev:) identity required — old password sessions invalid.
  if (empty($payload["googleId"])) {
    return null;
  }
  if ((int) $payload["exp"] < time()) {
    return null;
  }
  return [
    "userId" => (string) $payload["userId"],
    "googleId" => (string) $payload["googleId"],
    "email" => (string) $payload["email"],
    "name" => (string) ($payload["name"] ?? $payload["email"]),
    "picture" => $payload["picture"] ?? null,
  ];
}

function tipy_current_session(): ?array {
  $session = tipy_verify_session_token($_COOKIE[TIPY_SESSION_COOKIE] ?? null);
  if ($session) {
    tipy_issue_session_for_user([
      "id" => $session["userId"],
      "googleId" => $session["googleId"],
      "email" => $session["email"],
      "name" => $session["name"],
      "picture" => $session["picture"] ?? null,
    ]);
  }
  return $session;
}

function tipy_issue_session_for_user(array $user): void {
  $token = tipy_create_session_token([
    "userId" => $user["id"],
    "googleId" => $user["googleId"] ?? "",
    "email" => $user["email"],
    "name" => $user["name"],
    "picture" => $user["picture"] ?? null,
  ]);
  tipy_set_cookie(TIPY_SESSION_COOKIE, $token, TIPY_SESSION_MAX_AGE);
}

function tipy_google_auth_url(string $state): string {
  $cfg = tipy_load_config();
  $params = http_build_query([
    "client_id" => $cfg["google_client_id"],
    "redirect_uri" => tipy_oauth_redirect_uri(),
    "response_type" => "code",
    "scope" => "openid email profile",
    "state" => $state,
    "access_type" => "online",
    "prompt" => "select_account",
  ]);
  return "https://accounts.google.com/o/oauth2/v2/auth?" . $params;
}

function tipy_http_post_form(string $url, array $fields, int $timeout = 30): array {
  $body = http_build_query($fields);
  if (function_exists("curl_init")) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_POST => true,
      CURLOPT_POSTFIELDS => $body,
      CURLOPT_HTTPHEADER => [
        "Content-Type: application/x-www-form-urlencoded",
        "Accept: application/json",
        "User-Agent: " . tipy_http_default_ua(),
      ],
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => $timeout,
      CURLOPT_CONNECTTIMEOUT => 8,
    ]);
    $raw = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
  } else {
    $ctx = stream_context_create([
      "http" => [
        "method" => "POST",
        "header" => "Content-Type: application/x-www-form-urlencoded\r\nAccept: application/json\r\n",
        "content" => $body,
        "timeout" => $timeout,
        "ignore_errors" => true,
      ],
    ]);
    $raw = file_get_contents($url, false, $ctx);
    $code = 0;
  }
  $data = json_decode((string) $raw, true);
  return ["code" => $code, "data" => is_array($data) ? $data : [], "raw" => (string) $raw];
}

function tipy_exchange_google_code(string $code): array {
  $cfg = tipy_load_config();
  $token = tipy_http_post_form("https://oauth2.googleapis.com/token", [
    "code" => $code,
    "client_id" => $cfg["google_client_id"],
    "client_secret" => $cfg["google_client_secret"],
    "redirect_uri" => tipy_oauth_redirect_uri(),
    "grant_type" => "authorization_code",
  ]);
  $access = $token["data"]["access_token"] ?? null;
  if (!$access) {
    throw new RuntimeException($token["data"]["error_description"] ?? "Google token exchange failed");
  }
  $profile = tipy_http_get_json("https://openidconnect.googleapis.com/v1/userinfo", [
    "Authorization: Bearer " . $access,
  ]);
  $p = $profile["data"];
  if (empty($p["sub"]) || empty($p["email"])) {
    throw new RuntimeException("Nepodarilo sa načítať Google profil.");
  }
  return [
    "googleId" => (string) $p["sub"],
    "email" => (string) $p["email"],
    "name" => (string) ($p["name"] ?? $p["email"]),
    "picture" => $p["picture"] ?? null,
  ];
}

/**
 * Upsert by googleId, else by email. Preserves custom nickname on re-login.
 */
function tipy_upsert_user(array $profile): array {
  $saved = null;
  tipy_with_store_lock(static function (array $store) use ($profile, &$saved) {
    $email = strtolower((string) $profile["email"]);
    $googleId = (string) $profile["googleId"];
    foreach ($store["users"] as &$u) {
      $sameGoogle = ($u["googleId"] ?? "") !== "" && ($u["googleId"] ?? "") === $googleId;
      $sameEmail = strtolower((string) ($u["email"] ?? "")) === $email;
      if (!$sameGoogle && !$sameEmail) {
        continue;
      }
      $u["googleId"] = $googleId;
      $u["email"] = $email;
      $u["picture"] = $profile["picture"] ?? ($u["picture"] ?? null);
      // Keep existing nickname; seed from Google only if empty.
      if (trim((string) ($u["name"] ?? "")) === "") {
        $u["name"] = $profile["name"] ?: $email;
        $u["nameKey"] = tipy_normalize_name($u["name"]);
      }
      // Drop password-era hash — Google is the only auth.
      unset($u["passwordHash"]);
      $saved = $u;
      return $store;
    }
    unset($u);
    $name = trim((string) ($profile["name"] ?? "")) !== "" ? (string) $profile["name"] : $email;
    $saved = [
      "id" => bin2hex(random_bytes(16)),
      "googleId" => $googleId,
      "email" => $email,
      "name" => $name,
      "nameKey" => tipy_normalize_name($name),
      "picture" => $profile["picture"] ?? null,
      "credits" => tipy_default_credits(),
      "createdAt" => gmdate("c"),
    ];
    $store["users"][] = $saved;
    return $store;
  });
  return $saved;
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
    "mode" => "google",
    "googleConfigured" => tipy_google_configured(),
    "allowDevLogin" => tipy_allow_dev_login(),
    "allowDevTools" => tipy_allow_dev_tools(),
    "oauthRedirectUri" => tipy_oauth_redirect_uri(),
    "sessionSecretSet" => $secret !== "" && $secret !== "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  ];
}
