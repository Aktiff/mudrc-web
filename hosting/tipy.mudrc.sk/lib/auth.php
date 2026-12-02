<?php
declare(strict_types=1);

const TIPY_SESSION_COOKIE = "tipy_session";
const TIPY_OAUTH_STATE_COOKIE = "tipy_oauth_state";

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

function tipy_allow_dev_login(): bool {
  $cfg = tipy_load_config();
  if (array_key_exists("allow_dev_login", $cfg)) {
    return (bool) $cfg["allow_dev_login"];
  }
  return !tipy_google_configured();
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

function tipy_create_session_token(array $user, int $maxAge = 2592000): string {
  $payload = [
    "userId" => $user["userId"],
    "googleId" => $user["googleId"],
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
  if ((int) $payload["exp"] < time()) {
    return null;
  }
  return [
    "userId" => (string) $payload["userId"],
    "googleId" => (string) ($payload["googleId"] ?? ""),
    "email" => (string) $payload["email"],
    "name" => (string) ($payload["name"] ?? $payload["email"]),
    "picture" => $payload["picture"] ?? null,
  ];
}

function tipy_current_session(): ?array {
  return tipy_verify_session_token($_COOKIE[TIPY_SESSION_COOKIE] ?? null);
}

function tipy_oauth_redirect_uri(): string {
  return tipy_public_base() . "/api/auth-callback.php";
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

function tipy_http_post_form(string $url, array $fields): array {
  $body = http_build_query($fields);
  if (function_exists("curl_init")) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_POST => true,
      CURLOPT_POSTFIELDS => $body,
      CURLOPT_HTTPHEADER => ["Content-Type: application/x-www-form-urlencoded", "Accept: application/json"],
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => 30,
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
        "timeout" => 30,
        "ignore_errors" => true,
      ],
    ]);
    $raw = file_get_contents($url, false, $ctx);
    $code = 0;
  }
  $data = json_decode((string) $raw, true);
  return ["code" => $code, "data" => is_array($data) ? $data : [], "raw" => (string) $raw];
}

function tipy_http_get_json(string $url, array $headers = []): array {
  $headerLines = array_merge(["Accept: application/json"], $headers);
  if (function_exists("curl_init")) {
    $ch = curl_init($url);
    curl_setopt_array($ch, [
      CURLOPT_HTTPHEADER => $headerLines,
      CURLOPT_RETURNTRANSFER => true,
      CURLOPT_TIMEOUT => 30,
      CURLOPT_USERAGENT => "mudrc-tipy/0.1 (tipy.mudrc.sk)",
    ]);
    $raw = curl_exec($ch);
    $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);
  } else {
    $ctx = stream_context_create([
      "http" => [
        "method" => "GET",
        "header" => implode("\r\n", $headerLines) . "\r\n",
        "timeout" => 30,
        "ignore_errors" => true,
      ],
    ]);
    $raw = file_get_contents($url, false, $ctx);
    $code = 0;
  }
  $data = json_decode((string) $raw, true);
  return ["code" => $code, "data" => is_array($data) ? $data : []];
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

function tipy_upsert_user(array $profile): array {
  $saved = null;
  tipy_with_store_lock(static function (array $store) use ($profile, &$saved) {
    foreach ($store["users"] as &$u) {
      if (($u["googleId"] ?? "") === $profile["googleId"]
        || strtolower((string) ($u["email"] ?? "")) === strtolower($profile["email"])) {
        $u["email"] = strtolower($profile["email"]);
        $u["name"] = $profile["name"] ?: $u["name"];
        $u["picture"] = $profile["picture"] ?? ($u["picture"] ?? null);
        $saved = $u;
        return $store;
      }
    }
    unset($u);
    $saved = [
      "id" => bin2hex(random_bytes(16)),
      "googleId" => $profile["googleId"],
      "email" => strtolower($profile["email"]),
      "name" => $profile["name"],
      "picture" => $profile["picture"] ?? null,
      "createdAt" => gmdate("c"),
    ];
    $store["users"][] = $saved;
    return $store;
  });
  return $saved;
}

function tipy_auth_diagnostics(): array {
  return [
    "googleConfigured" => tipy_google_configured(),
    "allowDevLogin" => tipy_allow_dev_login(),
    "sessionSecretSet" => trim((string) (tipy_load_config()["session_secret"] ?? "")) !== ""
      && tipy_load_config()["session_secret"] !== "VYGENERUJ_DLHY_NAHODNY_RETAZEC",
  ];
}
