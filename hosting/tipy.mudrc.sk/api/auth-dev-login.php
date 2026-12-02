<?php
declare(strict_types=1);
require_once dirname(__DIR__) . "/lib/bootstrap.php";

if (($_SERVER["REQUEST_METHOD"] ?? "") !== "POST") {
  tipy_json(["error" => "POST only"], 405);
}
if (!tipy_allow_dev_login()) {
  tipy_json(["error" => "Dev login je vypnutý."], 403);
}

$body = tipy_read_json_body();
$email = strtolower(trim((string) ($body["email"] ?? "dev@tipy.local")));
$name = trim((string) ($body["name"] ?? "Dev Tipér")) ?: "Dev Tipér";

$user = tipy_upsert_user([
  "googleId" => "dev:" . $email,
  "email" => $email,
  "name" => $name,
  "picture" => null,
]);

$token = tipy_create_session_token([
  "userId" => $user["id"],
  "googleId" => $user["googleId"],
  "email" => $user["email"],
  "name" => $user["name"],
  "picture" => null,
]);
tipy_set_cookie(TIPY_SESSION_COOKIE, $token, 60 * 60 * 24 * 30);
tipy_json(["ok" => true, "user" => $user]);
