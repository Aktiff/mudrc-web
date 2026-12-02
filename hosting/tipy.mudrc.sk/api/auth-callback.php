<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

$code = (string) ($_GET["code"] ?? "");
$state = (string) ($_GET["state"] ?? "");
$err = (string) ($_GET["error"] ?? "");
$cookieState = (string) ($_COOKIE[TIPY_OAUTH_STATE_COOKIE] ?? "");

$fail = static function (string $msg): void {
  tipy_clear_cookie(TIPY_OAUTH_STATE_COOKIE);
  header("Location: /?authError=" . rawurlencode($msg));
  exit;
};

if ($err !== "") {
  $fail($err);
}
if ($code === "" || $state === "" || $cookieState === "" || !hash_equals($cookieState, $state)) {
  $fail("Neplatný OAuth state.");
}

try {
  $profile = tipy_exchange_google_code($code);
  $user = tipy_upsert_user($profile);
  $token = tipy_create_session_token([
    "userId" => $user["id"],
    "googleId" => $user["googleId"],
    "email" => $user["email"],
    "name" => $user["name"],
    "picture" => $user["picture"] ?? null,
  ]);
  tipy_set_cookie(TIPY_SESSION_COOKIE, $token, 60 * 60 * 24 * 30);
  tipy_clear_cookie(TIPY_OAUTH_STATE_COOKIE);
  header("Location: /");
  exit;
} catch (Throwable $e) {
  $fail($e->getMessage());
}
